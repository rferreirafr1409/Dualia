-- DUA-162 : accord explicite avant tout envoi de données à l'IA (Anthropic),
-- exigé par Apple (règle 5.1.2(i)). Date de l'accord, null = pas d'accord.
-- Lue par l'app pour le parent connecté ET pour son co-parent (un message
-- n'est analysé que si son auteur a accepté) : la lecture des fiches parents
-- de la famille est déjà permise par les règles existantes.
--
-- DUA-165 : un e-mail à l'équipe à chaque message signalé (Apple, règle 1.2).
-- Même mécanisme que les retours « Donner mon avis » (20261120) : le backend
-- reçoit { type: 'signalement', id }, relit le signalement et envoie l'e-mail.
--
-- PROD : coller tel quel. PRÉPROD : remplacer l'adresse du backend par
-- https://dualia-backend-preprod.vercel.app/api/notifier-retour
-- Prérequis : PR dualia-backend « notifier-signalement » déployée.

alter table public.parents add column if not exists consentement_ia_at timestamptz;
grant update (consentement_ia_at) on public.parents to authenticated;

create extension if not exists pg_net with schema extensions;

alter table public.signalements_messages
  add column if not exists notifie_le timestamptz;

update public.signalements_messages set notifie_le = created_at where notifie_le is null;

create or replace function public.notifier_nouveau_signalement()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  begin
    perform net.http_post(
      url := 'https://dualia-backend.vercel.app/api/notifier-retour',
      body := jsonb_build_object('type', 'signalement', 'id', new.id),
      headers := jsonb_build_object('Content-Type', 'application/json')
    );
  exception when others then
    -- Jamais de signalement perdu à cause de la notification.
    raise warning 'notifier_nouveau_signalement : %', sqlerrm;
  end;
  return new;
end;
$$;

drop trigger if exists signalements_notifier on public.signalements_messages;
create trigger signalements_notifier
  after insert on public.signalements_messages
  for each row execute function public.notifier_nouveau_signalement();
