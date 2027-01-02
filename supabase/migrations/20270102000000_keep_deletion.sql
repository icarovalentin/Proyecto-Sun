-- Sun - Una guardia eliminada no vuelve por un aparato desactualizado.
-- El app nuevo ya lo revisa antes de subir; esta regla vale también para las versiones anteriores, que
-- suben su copia viva sin saber que la guardia se eliminó en otro aparato. No cambia ni borra datos.
--
-- Restaurar sube la guardia tal como se eliminó, en todas las versiones del app: eso pasa. Si además trae
-- otro dato cambiado, es una edición hecha sin saber: la fila queda como está, el aparato recibe la versión
-- eliminada como respuesta, igual que cuando pierde por fecha, y guarda su edición en la Papelera.

create function sun_private.keep_deletion() returns trigger
language plpgsql set search_path = pg_catalog as $$
declare
  stamps constant text[] := array['created_at', 'updated_at', 'deleted_at', 'server_updated_at'];
begin
  if to_jsonb(new) - stamps || jsonb_build_object('tipo', coalesce(new.tipo, 'regular'))
     = to_jsonb(old) - stamps || jsonb_build_object('tipo', coalesce(old.tipo, 'regular')) then
    return new;
  end if;
  return null;
end $$;
revoke all on function sun_private.keep_deletion() from public, anon, authenticated;

create trigger guardias_keep_deletion before update on public.guardias
  for each row when (old.deleted_at is not null and new.deleted_at is null)
  execute function sun_private.keep_deletion();
