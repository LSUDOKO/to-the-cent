-- Postgres only. The website may add events and read them. It cannot change or delete history,
-- even if its code is wrong. The password is set outside this file.
grant usage on schema public to website;
grant select, insert on case_events to website;
