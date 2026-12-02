/**
 * Spanish (Paraguay), voseo. Source catalog: every other catalog must have exactly these keys.
 * Placeholders use {name}.
 */
export const esPY = {
  'app.name': 'Sun',
  'app.title': 'Sun - Gestor de guardias',
  'app.tagline': 'Tus guardias y tus cobros, en orden.',

  'country.PY': 'Paraguay',
  'country.BR': 'Brasil',
  'country.AR': 'Argentina',
  'country.comingSoon': 'próximamente',

  'nav.resumen': 'Resumen',
  'nav.finanzas': 'Guardias & Finanzas',
  'nav.finanzasShort': 'Finanzas',
  'nav.calendario': 'Calendario',
  'nav.equipos': 'Equipos',
  'nav.equiposLocked': 'Equipos · próximamente',
  'nav.perfil': 'Perfil',
  'nav.nuevaGuardia': 'Nueva guardia',
  'nav.registerGuardia': 'Registrar guardia',
  'nav.mainLabel': 'Navegación principal',
  'nav.back': 'Volver',
  'nav.close': 'Cerrar',

  'sync.localOnly': 'Guardado en este dispositivo',
  'sync.pending': '{count} cambios guardados sin conexión',

  'f1.wip.calendario': 'Calendario mensual Solsticio en el siguiente paso (F1-2).',
  'f1.wip.tab': 'Pantalla en preparación sobre el diseño Solsticio.',

  'jornada.diurna': 'Diurna',
  'jornada.nocturna': 'Nocturna',
  'tipoDia.semana': 'Día de semana',
  'tipoDia.finde': 'Fin de semana',
  'tipoDia.feriado': 'Feriado',
  'guardia.nextDay': '+1 día',
  'guardia.hours': '{hours} h',

  'batch.pendiente': 'Vence en {days} días',
  'batch.venceHoy': 'Vence hoy',
  'batch.atrasado': 'Atrasado {days} días',
  'batch.cobrado': 'Cobrado el {date}',
  'batch.teDeben': 'Te deben',

  'conflict.overlap': 'Esta guardia se superpone con otra. ¿La guardás igual?',
  'conflict.overlap.action': 'Guardar igual',
  'conflict.sameDay': 'Ya tenés otra guardia ese día: jornadas seguidas.',
  'conflict.free': 'Día libre. ¡Todo en orden!',

  'rate.inherits': 'Hereda de {source}',

  'equipos.badge': 'Plan de equipos · v2',
  'equipos.title': 'Equipos para instituciones',
  'equipos.notify': 'Avisarme cuando esté disponible',

  'error.institution.nameRequired': 'Poné un nombre para la institución.',
  'error.institution.colorInvalid': 'Elegí un color válido.',
  'error.institution.baseRateRequired': 'La tarifa diurna de semana es obligatoria.',
  'error.institution.rateInvalid': 'Revisá las tarifas: tienen que ser números enteros.',
  'error.institution.timesInvalid': 'Revisá los horarios (HH:MM).',
  'error.institution.diaPagoRange': 'El día de pago va del 1 al 28.',
  'error.guardia.institutionRequired': 'Elegí una institución.',
  'error.guardia.dateInvalid': 'La fecha no es válida.',
  'error.guardia.timesInvalid': 'Revisá los horarios (HH:MM).',
  'error.guardia.amountInvalid': 'El monto tiene que ser un número entero.',
  'error.cobro.institutionRequired': 'Elegí una institución.',
  'error.cobro.periodInvalid': 'El período no es válido.',
  'error.cobro.paidOnInvalid': 'La fecha de pago no es válida.',
  'error.cobro.amountInvalid': 'El monto recibido tiene que ser un número entero.',

  'dev.engine.title': 'Motor de cálculo',
  'dev.engine.subtitle': 'Ejemplos reales de IPS Ingavi calculados por el núcleo.',
  'dev.engine.case': 'Caso',
  'dev.engine.total': 'Total',
  'dev.engine.countries': 'Países',
} as const;

export type MessageKey = keyof typeof esPY;
export type Catalog = Record<MessageKey, string>;
