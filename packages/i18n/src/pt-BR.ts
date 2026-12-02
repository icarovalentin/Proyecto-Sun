import type { Catalog } from './es-PY';

/** Portuguese (Brazil). Country disabled in the MVP; used for the store title and future launch. */
export const ptBR: Catalog = {
  'app.name': 'Sun',
  'app.title': 'Sun - Gestão de Plantões',
  'app.tagline': 'Seus plantões e recebimentos, em ordem.',

  'country.PY': 'Paraguay',
  'country.BR': 'Brasil',
  'country.AR': 'Argentina',
  'country.comingSoon': 'em breve',

  'nav.resumen': 'Resumo',
  'nav.finanzas': 'Plantões & Finanças',
  'nav.finanzasShort': 'Finanças',
  'nav.calendario': 'Calendário',
  'nav.equipos': 'Equipes',
  'nav.equiposLocked': 'Equipes · em breve',
  'nav.perfil': 'Perfil',
  'nav.nuevaGuardia': 'Novo plantão',
  'nav.registerGuardia': 'Registrar plantão',
  'nav.mainLabel': 'Navegação principal',
  'nav.back': 'Voltar',
  'nav.close': 'Fechar',

  'sync.localOnly': 'Salvo neste aparelho',
  'sync.pending': '{count} alterações salvas offline',

  'f1.wip.calendario': 'Calendário mensal Solsticio na próxima etapa (F1-2).',
  'f1.wip.tab': 'Tela em preparação sobre o visual Solsticio.',

  'jornada.diurna': 'Diurno',
  'jornada.nocturna': 'Noturno',
  'tipoDia.semana': 'Dia de semana',
  'tipoDia.finde': 'Fim de semana',
  'tipoDia.feriado': 'Feriado',
  'guardia.nextDay': '+1 dia',
  'guardia.hours': '{hours} h',

  'batch.pendiente': 'Vence em {days} dias',
  'batch.venceHoy': 'Vence hoje',
  'batch.atrasado': 'Atrasado {days} dias',
  'batch.cobrado': 'Recebido em {date}',
  'batch.teDeben': 'Te devem',

  'conflict.overlap': 'Este plantão se sobrepõe a outro. Salvar mesmo assim?',
  'conflict.overlap.action': 'Salvar mesmo assim',
  'conflict.sameDay': 'Você já tem outro plantão neste dia: jornadas seguidas.',
  'conflict.free': 'Dia livre. Tudo certo!',

  'rate.inherits': 'Herda de {source}',

  'equipos.badge': 'Plano de equipes · v2',
  'equipos.title': 'Equipes para instituições',
  'equipos.notify': 'Avisar quando estiver disponível',

  'error.institution.nameRequired': 'Informe um nome para a instituição.',
  'error.institution.colorInvalid': 'Escolha uma cor válida.',
  'error.institution.baseRateRequired': 'A tarifa diurna de dia de semana é obrigatória.',
  'error.institution.rateInvalid': 'Revise as tarifas: devem ser números inteiros.',
  'error.institution.timesInvalid': 'Revise os horários (HH:MM).',
  'error.institution.diaPagoRange': 'O dia de pagamento vai de 1 a 28.',
  'error.guardia.institutionRequired': 'Escolha uma instituição.',
  'error.guardia.dateInvalid': 'A data não é válida.',
  'error.guardia.timesInvalid': 'Revise os horários (HH:MM).',
  'error.guardia.amountInvalid': 'O valor deve ser um número inteiro.',
  'error.cobro.institutionRequired': 'Escolha uma instituição.',
  'error.cobro.periodInvalid': 'O período não é válido.',
  'error.cobro.paidOnInvalid': 'A data de pagamento não é válida.',
  'error.cobro.amountInvalid': 'O valor recebido deve ser um número inteiro.',

  'dev.engine.title': 'Motor de cálculo',
  'dev.engine.subtitle': 'Exemplos reais do IPS Ingavi calculados pelo núcleo.',
  'dev.engine.case': 'Caso',
  'dev.engine.total': 'Total',
  'dev.engine.countries': 'Países',
};
