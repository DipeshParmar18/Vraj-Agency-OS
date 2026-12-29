-- Adds the social media agent. Run once, after 0011_steps_check_backup.sql. No data is changed or deleted.
-- Its own weekly run starts off: switch it on in Agents.
insert into public.agent_settings (agent_id, schedule) values ('social', 'off');
