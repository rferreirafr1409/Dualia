-- 20261216_decisions_reponse_autre_parent.sql
--
-- Une décision proposée ne peut être acceptée ou refusée que par l'AUTRE
-- parent. L'écran le respecte désormais (PR « avatar / décisions »), mais un
-- client modifié pourrait toujours écrire statut = 'acceptée' sur sa propre
-- proposition : la politique RLS acces_famille autorise toute écriture d'un
-- membre de la famille. Ce trigger ferme la porte côté base.
--
-- Il ne s'applique qu'aux appels d'un utilisateur connecté (auth.uid() non
-- nul) : l'éditeur SQL du dashboard et les scripts de démo restent libres.
--
-- À coller dans Supabase > SQL Editor (preprod puis prod). Rejouable.

create or replace function public.decisions_reponse_autre_parent()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  moi uuid := auth.uid();
  mon_parent uuid;
begin
  if moi is null then
    return new;
  end if;

  select id into mon_parent
  from parents
  where user_id = moi and famille_id = coalesce(new.famille_id, old.famille_id)
  limit 1;

  if tg_op = 'INSERT' then
    -- On ne propose qu'en son propre nom, et une proposition naît en attente.
    if new.auteur_id is not null and new.auteur_id is distinct from mon_parent then
      raise exception 'Une décision ne peut être proposée qu''en votre nom.' using errcode = '42501';
    end if;
    if new.statut not in ('proposée', 'en_attente') then
      raise exception 'Une décision proposée doit d''abord être en attente.' using errcode = '42501';
    end if;
    return new;
  end if;

  -- UPDATE
  if new.auteur_id is distinct from old.auteur_id then
    raise exception 'L''auteur d''une décision ne peut pas être modifié.' using errcode = '42501';
  end if;

  if old.statut in ('proposée', 'en_attente')
     and new.statut in ('acceptée', 'refusée')
     and old.auteur_id is not null
     and old.auteur_id = mon_parent then
    raise exception 'Seul l''autre parent peut répondre à votre proposition.' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists decisions_reponse_autre_parent on public.decisions;
create trigger decisions_reponse_autre_parent
  before insert or update on public.decisions
  for each row execute function public.decisions_reponse_autre_parent();
