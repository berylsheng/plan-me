begin;
select plan(18);

-- Alice and Bob are a family; Cara is outside it.
select tests.create_user('11111111-1111-1111-1111-111111111111', 'alice@test.nz', 'Alice');
select tests.create_user('22222222-2222-2222-2222-222222222222', 'bob@test.nz', 'Bob');
select tests.create_user('33333333-3333-3333-3333-333333333333', 'cara@test.nz', 'Cara');
select tests.add_to_family('22222222-2222-2222-2222-222222222222', tests.make_family('11111111-1111-1111-1111-111111111111'));

select tests.login_as('11111111-1111-1111-1111-111111111111');
insert into public.term_plans (id, owner_id, year, term, doc)
values ('eeeeeeee-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 2027, 1, '{"v": 1}');
insert into public.term_plans (id, owner_id, visibility, year, term, doc)
values ('eeeeeeee-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'shared', 2027, 1, '{"v": 1}');
reset role;

select is(
  (select family_id from public.term_plans where id = 'eeeeeeee-0000-0000-0000-000000000002'),
  tests.family_of('11111111-1111-1111-1111-111111111111'),
  'sharing a term plan attaches the creator''s family');

-- Bob, a family member
select tests.login_as('22222222-2222-2222-2222-222222222222');

select is(
  (select array_agg(id) from public.term_plans),
  array['eeeeeeee-0000-0000-0000-000000000002'::uuid],
  'a family member sees shared term plans but not personal ones');

update public.term_plans set doc = '{"v": 1, "stage": "confirm"}'
 where id = 'eeeeeeee-0000-0000-0000-000000000002';

select is(
  (select doc->>'stage' from public.term_plans where id = 'eeeeeeee-0000-0000-0000-000000000002'),
  'confirm',
  'a family member can update a shared term plan');

-- Cara, outside the family
reset role;
select tests.login_as('33333333-3333-3333-3333-333333333333');

select is((select count(*)::int from public.term_plans), 0, 'someone outside the family sees no term plans');

select throws_ok(
  $$insert into public.term_plans (id, owner_id, year, term, doc)
    values (gen_random_uuid(), '11111111-1111-1111-1111-111111111111', 2027, 1, '{"v": 1}')$$,
  '42501', null,
  'a user cannot create a term plan owned by someone else');

select throws_ok(
  $$insert into public.term_plans (id, owner_id, visibility, year, term, doc)
    values (gen_random_uuid(), '33333333-3333-3333-3333-333333333333', 'shared', 2027, 1, '{"v": 1}')$$,
  'P0001', 'not_in_family',
  'sharing a term plan needs a family');

-- Alice, the creator
reset role;
select tests.login_as('11111111-1111-1111-1111-111111111111');

select is(
  (select count(*)::int from public.term_plans where id = 'eeeeeeee-0000-0000-0000-000000000001'),
  1,
  'the creator sees their personal term plan');

select throws_ok(
  $$update public.term_plans set id = gen_random_uuid()
     where id = 'eeeeeeee-0000-0000-0000-000000000001'$$,
  '42501', 'id_cannot_change',
  'a term plan''s id cannot be changed');

select throws_ok(
  $$update public.term_plans set owner_id = '22222222-2222-2222-2222-222222222222'
     where id = 'eeeeeeee-0000-0000-0000-000000000001'$$,
  '42501', 'owner_cannot_change',
  'a term plan''s owner cannot be changed');

select throws_ok(
  $$insert into public.term_plans (id, owner_id, year, term, doc)
    values (gen_random_uuid(), '11111111-1111-1111-1111-111111111111', 2027, 5, '{"v": 1}')$$,
  '23514', null,
  'term must be from 1 to 4');

select throws_ok(
  $$insert into public.term_plans (id, owner_id, year, term, doc)
    values (gen_random_uuid(), '11111111-1111-1111-1111-111111111111', 1999, 1, '{"v": 1}')$$,
  '23514', null,
  'year must be from 2020 to 2100');

select throws_ok(
  $$insert into public.term_plans (id, owner_id, year, term, doc)
    values (gen_random_uuid(), '11111111-1111-1111-1111-111111111111', 2027, 1, '[]')$$,
  '23514', null,
  'the doc must be a JSON object');

select throws_ok(
  $$insert into public.term_plans (id, owner_id, year, term, doc)
    values (gen_random_uuid(), '11111111-1111-1111-1111-111111111111', 2027, 1,
            jsonb_build_object('v', 1, 'pad', repeat('x', 262144)))$$,
  '23514', null,
  'a doc over 256 KB is refused');

select throws_ok(
  $$delete from public.term_plans where id = 'eeeeeeee-0000-0000-0000-000000000001'$$,
  '42501', null,
  'term plans cannot be hard-deleted');

-- Cara, alone in her family, shares a plan and leaves
reset role;
select tests.make_family('33333333-3333-3333-3333-333333333333');
select tests.login_as('33333333-3333-3333-3333-333333333333');
insert into public.term_plans (id, owner_id, visibility, year, term, doc)
values ('eeeeeeee-0000-0000-0000-000000000003', '33333333-3333-3333-3333-333333333333', 'shared', 2027, 2, '{"v": 1}');
select public.leave_family();
reset role;

select is(
  (select visibility || ':' || coalesce(family_id::text, 'none') from public.term_plans
    where id = 'eeeeeeee-0000-0000-0000-000000000003'),
  'personal:none',
  'the last member keeps their shared term plans, as personal plans');

select tests.login_as('33333333-3333-3333-3333-333333333333');
select is(
  (select count(*)::int from public.term_plans where id = 'eeeeeeee-0000-0000-0000-000000000003'),
  1,
  'and can still see them');

-- Alice deletes her account while Bob is still in the family
reset role;
select tests.login_as('11111111-1111-1111-1111-111111111111');
select public.delete_account();
reset role;

select is(
  (select count(*)::int from public.term_plans where id = 'eeeeeeee-0000-0000-0000-000000000001'),
  0,
  'deleting an account deletes its personal term plans');

select is(
  (select visibility || ':' || coalesce(owner_id::text, 'none') from public.term_plans
    where id = 'eeeeeeee-0000-0000-0000-000000000002'),
  'shared:none',
  'shared term plans stay with the family, with no owner');

select * from finish();
rollback;
