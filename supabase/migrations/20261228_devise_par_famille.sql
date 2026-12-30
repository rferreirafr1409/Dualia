-- Devise par espace familial : euro, livre sterling ou franc suisse.
-- Les montants restent enregistres sans devise ; en changer ne convertit rien.
-- Rejouable sans risque. Les familles existantes restent en euros.

alter table public.familles
  add column if not exists devise text not null default 'EUR'
  constraint familles_devise_connue check (devise in ('EUR', 'GBP', 'CHF'));

comment on column public.familles.devise is
  'Devise d''affichage de tous les montants de la famille (EUR, GBP, CHF).';

-- La table familles n'a volontairement aucune regle d'ecriture pour les
-- parents : ils passent par cette fonction, qui ne touche que la devise de
-- leur propre famille (famille_ciblee refuse les autres).
create or replace function public.changer_devise(p_devise text, p_famille_id uuid default null)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_famille_id uuid := public.famille_ciblee(p_famille_id);
begin
  if p_devise is null or p_devise not in ('EUR', 'GBP', 'CHF') then
    raise exception 'devise_inconnue';
  end if;
  update familles set devise = p_devise where id = v_famille_id;
end;
$function$;

revoke all on function public.changer_devise(text, uuid) from public, anon;
grant execute on function public.changer_devise(text, uuid) to authenticated;
