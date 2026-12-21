import { ensure } from './server';
import { validGTIN } from './stock-model';
import type { Store } from './stock-query';

// CRC16-CCITT (0x1021) padrão BACEN para Pix EMV Copia e Cola.
function crc16(payload: string) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(id: string, val: string) {
  return id + String(val.length).padStart(2, '0') + val;
}

export function buildPixPayload({
  chave,
  recebedor,
  cidade,
  valorCentavos,
  txid,
}: {
  chave: string;
  recebedor: string;
  cidade: string;
  valorCentavos: number;
  txid: string;
}) {
  const cleanName = recebedor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .slice(0, 25) || 'NOTZFARMA';
  const cleanCity = cidade
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .slice(0, 15) || 'BRASIL';
  const cleanTx = txid.replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const gui = tlv('00', 'br.gov.bcb.pix') + tlv('01', chave.trim());
  const base =
    tlv('00', '01') +
    tlv('26', gui) +
    tlv('52', '0000') +
    tlv('53', '986') +
    (valorCentavos > 0 ? tlv('54', (valorCentavos / 100).toFixed(2)) : '') +
    tlv('58', 'BR') +
    tlv('59', cleanName) +
    tlv('60', cleanCity) +
    tlv('62', tlv('05', cleanTx)) +
    '6304';
  return base + crc16(base);
}

export async function importCatalogCsv(q: Store, csv: string) {
  const lines = csv
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  ensure(lines.length >= 2, 422, 'CSV deve conter cabeçalho e ao menos uma linha de produto.');
  const sep = lines[0].includes(';') ? ';' : ',';
  const header = lines[0].split(sep).map((h) => h.trim().toUpperCase());
  const idx = (name: string) => header.indexOf(name);
  ensure(
    idx('SKU') >= 0 && idx('DESCRICAO') >= 0 && idx('EAN') >= 0 && idx('PRECO') >= 0,
    422,
    'Cabeçalho CSV obrigatório: SKU, DESCRICAO, EAN, PRECO (opcionais: FABRICANTE, CATEGORIA, UNIDADE, EMBALAGEM, FATOR, CUSTO, PMC, CONTROLADO).',
  );

  let importados = 0;
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(sep).map((c) => c.trim().replace(/^"|"$/g, ''));
    const sku = (cols[idx('SKU')] || '').toUpperCase();
    const descricao = cols[idx('DESCRICAO')] || '';
    const ean = cols[idx('EAN')] || '';
    if (!sku || !descricao || !validGTIN(ean)) continue;

    const fabricante = (idx('FABRICANTE') >= 0 && cols[idx('FABRICANTE')]) || 'Laboratório';
    const rawCat = idx('CATEGORIA') >= 0 ? cols[idx('CATEGORIA')] : 'Outros';
    const categoria = ['Higiene', 'Perfumaria', 'Medicamento', 'Outros'].includes(rawCat)
      ? rawCat
      : 'Outros';
    const unidade = ((idx('UNIDADE') >= 0 && cols[idx('UNIDADE')]) || 'UN').toUpperCase();
    const embalagem = ((idx('EMBALAGEM') >= 0 && cols[idx('EMBALAGEM')]) || 'CX').toUpperCase();
    const fator = Math.max(1, Number(idx('FATOR') >= 0 ? cols[idx('FATOR')] : 1) || 1);
    const parseCents = (val?: string) => {
      if (!val) return 0;
      const n = Number(val.replace(',', '.'));
      return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
    };
    const precoCents = parseCents(cols[idx('PRECO')]);
    const custoCents = parseCents(idx('CUSTO') >= 0 ? cols[idx('CUSTO')] : '');
    const pmcCents = parseCents(idx('PMC') >= 0 ? cols[idx('PMC')] : '');
    const controlado =
      idx('CONTROLADO') >= 0 && ['1', 'SIM', 'S', 'TRUE'].includes((cols[idx('CONTROLADO')] || '').toUpperCase());

    const prod = await q.one<{ id: string }>(
      `insert into farmacia.produtos(org_id,sku,descricao,fabricante,categoria,unidade,exige_lote,controlado,custo_medio_centavos,pmc_centavos,criado_por)
       values($1,$2,$3,$4,$5,$6,true,$7,$8,$9,$10)
       on conflict(org_id,sku) do update
       set descricao=excluded.descricao,fabricante=excluded.fabricante,
           controlado=excluded.controlado,
           custo_medio_centavos=case when excluded.custo_medio_centavos>0 then excluded.custo_medio_centavos else farmacia.produtos.custo_medio_centavos end,
           pmc_centavos=coalesce(excluded.pmc_centavos,farmacia.produtos.pmc_centavos)
       returning id`,
      [q.org, sku, descricao, fabricante, categoria, unidade, controlado, custoCents, pmcCents || null, q.uid],
    );

    const hist = JSON.stringify([{ fator, embalagem, data: new Date().toISOString(), autor: q.uid }]);
    const pack = await q.one<{ id: string }>(
      `insert into farmacia.embalagens(org_id,produto_id,ean,fator,embalagem,historico)
       values($1,$2,$3,$4,$5,$6)
       on conflict(org_id,ean) do update set fator=excluded.fator
       returning id`,
      [q.org, prod.id, ean, fator, embalagem, hist],
    );

    if (precoCents > 0) {
      const existingPrice = await q.rows<{ id: string; historico: unknown[] }>(
        'select id,historico from farmacia.precos where org_id=$1 and loja_id=$2 and embalagem_id=$3 and ativo',
        [...q.args, pack.id],
      );
      const entry = { valor_centavos: precoCents, data: new Date().toISOString(), autor: q.uid };
      if (existingPrice[0]) {
        await q.db.query('update farmacia.precos set valor_centavos=$1,historico=$2 where id=$3', [
          precoCents,
          JSON.stringify([...(existingPrice[0].historico || []), entry]),
          existingPrice[0].id,
        ]);
      } else {
        await q.db.query(
          'insert into farmacia.precos(org_id,loja_id,embalagem_id,valor_centavos,historico,criado_por) values($1,$2,$3,$4,$5,$6)',
          [...q.args, pack.id, precoCents, JSON.stringify([entry]), q.uid],
        );
      }
    }
    importados++;
  }

  ensure(importados > 0, 422, 'Nenhuma linha válida encontrada no CSV (verifique os GTIN/EANs).');
  return { id: q.loja, resumo: `Catálogo CSV/CMED importado · ${importados} item(ns)`, importados };
}
