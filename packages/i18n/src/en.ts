import type { Catalog } from './es-PY';

/** English. Used for the store title and as a fallback. */
export const en: Catalog = {
  'app.name': 'Sun',
  'app.title': 'Sun - Shift Manager',
  'app.tagline': 'Your shifts and payments, in order.',

  'country.PY': 'Paraguay',
  'country.BR': 'Brazil',
  'country.AR': 'Argentina',
  'country.comingSoon': 'coming soon',

  'nav.resumen': 'Summary',
  'nav.finanzas': 'Shifts & Finances',
  'nav.finanzasShort': 'Finances',
  'nav.calendario': 'Calendar',
  'nav.equipos': 'Teams',
  'nav.equiposLocked': 'Teams · coming soon',
  'nav.perfil': 'Profile',
  'nav.nuevaGuardia': 'New shift',
  'nav.registerGuardia': 'Log shift',
  'nav.mainLabel': 'Main navigation',
  'nav.back': 'Back',
  'nav.close': 'Close',

  'sync.localOnly': 'Saved on this device',
  'sync.pending': '{count} changes saved offline',

  'f1.wip.calendario': 'Solsticio monthly calendar coming in the next step (F1-2).',
  'f1.wip.tab': 'Screen in preparation using the Solsticio design.',

  'jornada.diurna': 'Day',
  'jornada.nocturna': 'Night',
  'tipoDia.semana': 'Weekday',
  'tipoDia.finde': 'Weekend',
  'tipoDia.feriado': 'Holiday',
  'guardia.nextDay': '+1 day',
  'guardia.hours': '{hours} h',

  'batch.pendiente': 'Due in {days} days',
  'batch.venceHoy': 'Due today',
  'batch.atrasado': '{days} days overdue',
  'batch.cobrado': 'Paid on {date}',
  'batch.teDeben': 'Owed to you',

  'conflict.overlap': 'This shift overlaps another one. Save anyway?',
  'conflict.overlap.action': 'Save anyway',
  'conflict.sameDay': 'You already have a shift that day: back-to-back shifts.',
  'conflict.free': 'Free day. All good!',

  'rate.inherits': 'Inherits from {source}',

  'equipos.badge': 'Teams plan · v2',
  'equipos.title': 'Teams for institutions',
  'equipos.notify': 'Notify me when available',

  'error.institution.nameRequired': 'Enter a name for the institution.',
  'error.institution.colorInvalid': 'Pick a valid color.',
  'error.institution.baseRateRequired': 'The weekday day rate is required.',
  'error.institution.rateInvalid': 'Check the rates: they must be whole numbers.',
  'error.institution.timesInvalid': 'Check the times (HH:MM).',
  'error.institution.diaPagoRange': 'Pay day goes from 1 to 28.',
  'error.guardia.institutionRequired': 'Pick an institution.',
  'error.guardia.dateInvalid': 'The date is not valid.',
  'error.guardia.timesInvalid': 'Check the times (HH:MM).',
  'error.guardia.amountInvalid': 'The amount must be a whole number.',
  'error.cobro.institutionRequired': 'Pick an institution.',
  'error.cobro.periodInvalid': 'The period is not valid.',
  'error.cobro.paidOnInvalid': 'The payment date is not valid.',
  'error.cobro.amountInvalid': 'The received amount must be a whole number.',

  'dev.engine.title': 'Calculation engine',
  'dev.engine.subtitle': 'Real IPS Ingavi examples computed by the core.',
  'dev.engine.case': 'Case',
  'dev.engine.total': 'Total',
  'dev.engine.countries': 'Countries',
};
