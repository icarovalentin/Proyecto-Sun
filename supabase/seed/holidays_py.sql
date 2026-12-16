-- Paraguay statutory holidays 2026-2027, generated from @sun/core paraguayHolidays().
-- Review every December against official decrees (task F3-6).
-- Transfers and additional holidays: docs/feriados-revisao-anual.md.
insert into public.holidays (country_code, date, name, kind) values
  ('PY', '2026-01-01', 'Año Nuevo', 'fixed'),
  ('PY', '2026-03-01', 'Día de los Héroes', 'fixed'),
  ('PY', '2026-04-02', 'Jueves Santo', 'movable'),
  ('PY', '2026-04-03', 'Viernes Santo', 'movable'),
  ('PY', '2026-05-01', 'Día de los Trabajadores', 'fixed'),
  ('PY', '2026-05-14', 'Independencia Nacional', 'fixed'),
  ('PY', '2026-05-15', 'Independencia Nacional', 'fixed'),
  ('PY', '2026-06-12', 'Paz del Chaco', 'fixed'),
  ('PY', '2026-06-20', 'Día de la Jura de la Constitución Nacional', 'fixed'),
  ('PY', '2026-08-15', 'Fundación de Asunción', 'fixed'),
  ('PY', '2026-09-29', 'Victoria de Boquerón', 'fixed'),
  ('PY', '2026-12-08', 'Virgen de Caacupé', 'fixed'),
  ('PY', '2026-12-25', 'Navidad', 'fixed'),
  ('PY', '2027-01-01', 'Año Nuevo', 'fixed'),
  ('PY', '2027-03-01', 'Día de los Héroes', 'fixed'),
  ('PY', '2027-03-25', 'Jueves Santo', 'movable'),
  ('PY', '2027-03-26', 'Viernes Santo', 'movable'),
  ('PY', '2027-05-01', 'Día de los Trabajadores', 'fixed'),
  ('PY', '2027-05-14', 'Independencia Nacional', 'fixed'),
  ('PY', '2027-05-15', 'Independencia Nacional', 'fixed'),
  ('PY', '2027-06-12', 'Paz del Chaco', 'fixed'),
  ('PY', '2027-06-20', 'Día de la Jura de la Constitución Nacional', 'fixed'),
  ('PY', '2027-08-15', 'Fundación de Asunción', 'fixed'),
  ('PY', '2027-09-29', 'Victoria de Boquerón', 'fixed'),
  ('PY', '2027-12-08', 'Virgen de Caacupé', 'fixed'),
  ('PY', '2027-12-25', 'Navidad', 'fixed')
on conflict (country_code, date, name) do nothing;
