# Revisão anual dos feriados do Paraguai

A base legal fica em `packages/core/src/holidays.ts`; os dados iniciais de 2026–2027 ficam em
`supabase/seed/holidays_py.sql`. Transferências e feriados adicionais dependem de decreto e não
devem ser deduzidos apenas pelo dia da semana.

## Fontes oficiais

- [Lei 7544/2025 na Biblioteca e Arquivo do Congresso](https://www.bacn.gov.py/leyes-paraguayas/12908/ley-n-75442025-que-determina-los-feriados-nacionales-de-la-republica-del-paraguay-se-establecen-los-feriados-moviles-y-se-faculta-al-poder-ejecutivo-a-instituir-otros-feriados-en-situaciones-especiales):
  artigo 1º lista os feriados nacionais; artigos 2º e 3º regulam transferências; artigo 4º permite
  até três feriados adicionais por ano.
- [Portal de Normas e Decretos da Presidência](https://decretos.presidencia.gov.py/): confirmar
  transferências e feriados adicionais do ano seguinte.
- [Ficha técnica da Lei 7544 no Congresso](https://silpy.congreso.gov.py/web/ley/145843).

## Rotina

1. Na primeira semana de dezembro, comparar a base legal com a lei vigente e repetir a consulta
   antes de 1º de janeiro.
2. Gerar as datas de Semana Santa com `paraguayHolidays(ano)`; não calcular transferências por
   conveniência. Uma transferência só entra com decreto oficial e o par confirmação/tombstone do
   contrato V5.
3. Distinguir **feriado nacional** de **asueto**: asueto não tem automaticamente os efeitos de
   feriado nacional (artigo 7º).
4. Conferir exceções setoriais do decreto antes de aplicá-lo ao app, especialmente as regras para
   serviços de saúde. Em caso de dúvida, bloquear a alteração automática e pedir decisão de produto.
5. Atualizar testes e seed na mesma PR. Alterações na tabela publicada exigem autorização do Icaro;
   não são migrations de schema e não devem ser registradas em `supabase/migrations/state.json`.
6. Conferir no ambiente publicado as datas originais, transferidas e adicionais, inclusive o tipo
   de dia sugerido no Registro.

## Revisão de 15/12/2026

- A Lei 7544/2025 confirma **13 feriados legais em 2027**: 11 datas recorrentes mais Quinta e
  Sexta-feira Santa. A base anterior omitia 20 de junho, Dia de la Jura de la Constitución Nacional.
- A correção local inclui 20 de junho de 2026 e 2027 no núcleo e no seed, totalizando 26 linhas
  legais. Nenhuma escrita foi feita no Supabase.
- Até esta consulta, não foi localizado decreto oficial de transferência ou feriado adicional para 2027. Isso não comprova que não venha a ser publicado; repetir a consulta antes de janeiro.
- Decretos especiais de 2026 precisam de revisão própria, inclusive das exceções para serviços de
  saúde, antes de serem incorporados ao calendário automático.
