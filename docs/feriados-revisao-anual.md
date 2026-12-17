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

## Revisão de 17/12/2026

### 2027

- Nenhum decreto de transferência ou feriado adicional para 2027 encontrado até hoje. A imprensa
  lista só possibilidades, sem decreto: Paz del Chaco (12/06, sábado), Jura de la Constitución
  (20/06, domingo) e Boquerón (29/09, quarta)
  ([La Nación, 15/12/2026](https://www.lanacion.com.py/pais/2026/12/15/feriados-2027-en-paraguay-cuantos-fines-de-semana-largos-tendra-el-ano/)).
- A base do app segue certa para 2027: as 13 datas legais batem com a Lei 7544/2025.
- Falta só repetir a consulta no fim de dezembro, porque os traslados de anos anteriores saíram
  com antecedência em alguns anos e em 17/12/2024 no caso dos de 2025.

### Decretos especiais de 2026 (ainda fora do app)

A tabela publicada tem só as datas legais de 2026. Estes decretos mudaram o calendário de 2026:

| Data no app | Data real | O que foi                                          | Fonte                                                                                                                                            |
| ----------- | --------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 01/03       | 02/03     | Héroes, trasladado de domingo para segunda         | [ABC Color](https://www.abc.com.py/nacionales/2025/11/13/estos-son-los-feriados-para-el-2026/) (número do decreto não localizado)                |
| 20/06       | 22/06     | Jura de la Constitución, trasladado (Decreto 6215) | [cópia do decreto](https://grupovierci.brightspotcdn.com/39/cd/808fd5cf4b2a91e60a5b066dcbd0/decreto-6215-traslado-feriado-20-al-22-de-junio.pdf) |
| (nenhuma)   | 30/06     | Feriado nacional adicional, Mundial (Decreto 6280) | [Hoy](https://www.hoy.com.py/nacionales/2026/06/29/feriado-carajo)                                                                               |
| 29/09       | 28/09     | Boquerón, trasladado de terça para segunda         | [ABC Color](https://www.abc.com.py/nacionales/2025/11/13/estos-son-los-feriados-para-el-2026/) (número do decreto não localizado)                |
| (nenhuma)   | 07/12     | Feriado nacional adicional, véspera de Caacupé     | [DNIT, Decreto 7285/2026](https://www.dnit.gov.py/documents/d/portal-institucional/comunicados-feriados-7-y-8-de-diciembre2026)                  |

Ponto que pede decisão de produto: os Decretos 6215 e 6280 excluem do feriado os serviços médicos
de urgência e diálisis, e o público do Sun trabalha justamente em guardias. O texto do 7285 não foi
lido. Por isso nada disso entrou no app. Para aplicar, o Icaro decide como o Registro trata esses
dias (sugerir feriado ou deixar a escolha com o usuário) e autoriza a escrita na tabela publicada,
com o par transferência/tombstone do contrato V5 para os traslados.
