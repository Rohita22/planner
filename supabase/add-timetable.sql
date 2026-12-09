-- Adds your NTU classes (AY2026-27 Semester 2) to the planner. Run once in Supabase > SQL Editor.
-- Sign in to the app at least once first. Running it again does not create duplicates.
do $$
declare
  classes jsonb := '[
    {"id":"ntu-4023-tut","title":"SC4023 Tutorial","type":"class","area":"uni","date":"2027-01-18","start":"11:30","end":"12:20","location":"LT19A","repeat":"weekly","until":"2027-04-12","skip":["2027-02-08","2027-03-01","2027-03-22"]},
    {"id":"ntu-4023-tut-wk10","title":"SC4023 Tutorial","type":"class","area":"uni","date":"2027-03-22","start":"11:30","end":"12:20","location":"Online","repeat":"none","until":""},
    {"id":"ntu-4000-tut","title":"SC4000 Tutorial","type":"class","area":"uni","date":"2027-01-18","start":"12:30","end":"13:20","location":"LT2A","repeat":"weekly","until":"2027-04-12","skip":["2027-02-08","2027-03-01","2027-03-22"]},
    {"id":"ntu-4000-tut-wk10","title":"SC4000 Tutorial","type":"class","area":"uni","date":"2027-03-22","start":"12:30","end":"13:20","location":"Online","repeat":"none","until":""},
    {"id":"ntu-4023-lec","title":"SC4023 Lecture","type":"class","area":"uni","date":"2027-01-12","start":"15:30","end":"17:20","location":"LT1","repeat":"weekly","until":"2027-04-13","skip":["2027-03-02","2027-03-23"]},
    {"id":"ntu-4023-lec-wk10","title":"SC4023 Lecture","type":"class","area":"uni","date":"2027-03-23","start":"15:30","end":"17:20","location":"Online","repeat":"none","until":""},
    {"id":"ntu-4000-lec","title":"SC4000 Lecture","type":"class","area":"uni","date":"2027-01-13","start":"14:30","end":"16:20","location":"LT1A","repeat":"weekly","until":"2027-04-14","skip":["2027-03-03","2027-03-10","2027-03-24"]},
    {"id":"ntu-4000-lec-wk10","title":"SC4000 Lecture","type":"class","area":"uni","date":"2027-03-24","start":"14:30","end":"16:20","location":"Online","repeat":"none","until":""},
    {"id":"ntu-4001-tut","title":"SC4001 Tutorial","type":"class","area":"uni","date":"2027-01-20","start":"16:30","end":"17:20","location":"LT2A","repeat":"weekly","until":"2027-04-14","skip":["2027-03-03","2027-03-10","2027-03-24"]},
    {"id":"ntu-4001-tut-wk10","title":"SC4001 Tutorial","type":"class","area":"uni","date":"2027-03-24","start":"16:30","end":"17:20","location":"Online","repeat":"none","until":""},
    {"id":"ntu-4003-lec","title":"SC4003 Lecture","type":"class","area":"uni","date":"2027-01-14","start":"09:30","end":"11:20","location":"LT2A","repeat":"weekly","until":"2027-04-15","skip":["2027-03-04","2027-03-25"]},
    {"id":"ntu-4003-lec-wk10","title":"SC4003 Lecture","type":"class","area":"uni","date":"2027-03-25","start":"09:30","end":"11:20","location":"Online","repeat":"none","until":""},
    {"id":"ntu-4001-lec","title":"SC4001 Lecture","type":"class","area":"uni","date":"2027-01-14","start":"15:30","end":"17:20","location":"LT1","repeat":"weekly","until":"2027-04-15","skip":["2027-03-04","2027-03-25"]},
    {"id":"ntu-4001-lec-wk10","title":"SC4001 Lecture","type":"class","area":"uni","date":"2027-03-25","start":"15:30","end":"17:20","location":"Online","repeat":"none","until":""},
    {"id":"ntu-3099-lec","title":"SC3099 Lecture","type":"class","area":"uni","date":"2027-01-15","start":"08:30","end":"10:20","location":"LT2A","repeat":"none","until":""},
    {"id":"ntu-3099-lab","title":"SC3099 Lab","type":"class","area":"uni","date":"2027-01-22","start":"08:30","end":"11:20","location":"CCDS Lab","repeat":"weekly","until":"2027-04-09","skip":["2027-03-05","2027-03-26"]},
    {"id":"ntu-4003-tut","title":"SC4003 Tutorial","type":"class","area":"uni","date":"2027-01-22","start":"11:30","end":"12:20","location":"LT2A","repeat":"weekly","until":"2027-04-16","skip":["2027-03-05","2027-03-26"]}
  ]';
begin
  if not exists (select 1 from public.planner_state) then
    raise exception 'No planner yet: sign in to the app once, then run this again.';
  end if;

  update public.planner_state p
  set data = jsonb_set(p.data, '{events}', coalesce(p.data->'events', '[]'::jsonb) || coalesce((
        select jsonb_agg(c) from jsonb_array_elements(classes) c
        where not exists (
          select 1 from jsonb_array_elements(coalesce(p.data->'events', '[]'::jsonb)) e
          where e->>'id' = c->>'id')
      ), '[]'::jsonb)),
      version = p.version + 1,
      updated_at = now()
  where p.user_id is not null;
end $$;
