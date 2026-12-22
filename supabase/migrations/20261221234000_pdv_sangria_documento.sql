alter table farmacia.turnos
  add column limite_sangria_centavos integer
    check (limite_sangria_centavos between 1 and 100000000);

alter table farmacia.vendas
  add column documento_consumidor text
    check (documento_consumidor ~ '^([0-9]{11}|[0-9]{14})$');
