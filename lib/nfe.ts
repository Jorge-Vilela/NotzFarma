import { SaxesParser } from 'saxes';
import { ensure, Problem } from './server';

type Detail = { cEAN?: string; qCom?: string; uCom?: string; vUnCom?: string };
export function parseInvoice(xml: string) {
  ensure(
    Buffer.byteLength(xml) <= 1048576 && !/<!DOCTYPE|<!ENTITY/i.test(xml),
    422,
    'XML com declaração proibida ou maior que 1 MB.',
  );
  const parser = new SaxesParser({ xmlns: true });
  const stack: string[] = [],
    items: Detail[] = [];
  let chave = '',
    dest = '',
    razaoDest = '',
    emit = '',
    text = '',
    info = 0;
  const bad = () => {
    throw new Problem(422, 'XML de NF-e inválido. Confira a chave, os participantes e os produtos.');
  };
  parser.on('doctype', bad);
  parser.on('opentag', (tag) => {
    stack.push(tag.local);
    text = '';
    if (stack.length > 48) bad();
    if (tag.local === 'infNFe') {
      if (++info !== 1 || !/^(nfeProc\/)?NFe\/infNFe$/.test(stack.join('/'))) bad();
      const key = tag.attributes.Id?.value || '';
      if (!/^NFe\d{44}$/.test(key)) bad();
      chave = key.slice(3);
    }
    if (stack.join('/').endsWith('/infNFe/det')) {
      if (items.length >= 100) bad();
      items.push({});
    }
  });
  parser.on('text', (v) => (text += v));
  parser.on('cdata', (v) => (text += v));
  parser.on('closetag', () => {
    const path = stack.join('/'),
      value = text.trim();
    if (path.endsWith('/infNFe/dest/CNPJ')) {
      if (dest) bad();
      dest = value;
    }
    if (path.endsWith('/infNFe/emit/CNPJ')) {
      if (emit) bad();
      emit = value;
    }
    if (path.endsWith('/infNFe/dest/xNome')) razaoDest = value;
    const field = path.match(/\/infNFe\/det\/prod\/(cEAN|uCom|qCom|vUnCom)$/)?.[1] as
      keyof Detail | undefined;
    if (field) {
      const item = items.at(-1)!;
      if (item[field] !== undefined) bad();
      item[field] = value;
    }
    stack.pop();
    text = '';
  });
  try {
    parser.write(xml).close();
  } catch {
    bad();
  }
  if (
    !chave ||
    !/^\d{14}$/.test(dest) ||
    !/^\d{14}$/.test(emit) ||
    !items.length ||
    chave.slice(6, 20) !== emit
  )
    bad();
  return {
    chave,
    dest,
    razaoDest,
    emit,
    items: items.map((d) => {
      const q = d.qCom ?? '',
        price = d.vUnCom ?? '';
      ensure(
        d.cEAN && d.uCom && /^\d{1,8}(\.0+)?$/.test(q) && +q > 0 && /^\d{1,8}(\.\d{1,10})?$/.test(price),
        422,
        'Informe GTIN, unidade, quantidade inteira e preço em todos os itens da nota.',
      );
      return { ean: d.cEAN, unidade: d.uCom.toUpperCase(), quantidade: Number(q), preco: price };
    }),
  };
}
