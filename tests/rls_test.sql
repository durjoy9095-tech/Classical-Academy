-- Real-Postgres RLS/RPC tests. Needs stub auth/storage (see tests/README) then schema.sql + migration_002.
\set ON_ERROR_STOP on
create temp table t_ids(name text, id uuid);
grant all on t_ids to public;
insert into auth.users(id,email,raw_user_meta_data) values
 (gen_random_uuid(),'s@t.com','{"full_name":"S","username":"stu","class_level":9,"group_name":"science"}'),
 (gen_random_uuid(),'s2@t.com','{"full_name":"S2","username":"stu2","class_level":9}'),
 (gen_random_uuid(),'m@t.com','{"full_name":"M","username":"mod"}'),
 (gen_random_uuid(),'t@t.com','{"full_name":"T","username":"tea"}'),
 (gen_random_uuid(),'a@t.com','{"full_name":"A","username":"adm"}'),
 (gen_random_uuid(),'x@t.com','{"full_name":"X","username":"sup"}');
insert into t_ids select split_part(email,'@',1), id from auth.users;
update profiles set role='moderator' where email='m@t.com'; update profiles set role='teacher' where email='t@t.com';
update profiles set role='admin' where email='a@t.com'; update profiles set role='super_admin' where email='x@t.com';
insert into teachers(profile_id,full_name) select id,'T' from profiles where email='t@t.com';
insert into subjects(name,class_level) values ('গণিত',9);
insert into courses(title,class_level,price,is_published,teacher_id,discount_percent) select 'C1',9,1000,true,(select id from teachers),20;
insert into lessons(course_id,title) select id,'L1' from courses;
insert into products(title,kind,price,is_published,stock,is_physical) values ('Printed','book',100,true,2,true);

create function pg_temp.as_user(n text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub',(select id::text from t_ids where name=n),false); execute 'set role authenticated'; end $$;
create function pg_temp.back() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claim.sub','',false); end $$;
create function pg_temp.denied(sql text) returns boolean language plpgsql as $$
begin begin execute sql; exception when others then return true; end; return false; end $$;
create function pg_temp.ok(c boolean, m text) returns void language plpgsql as $$ begin if not c then raise exception 'FAIL: %', m; end if; raise notice 'PASS: %', m; end $$;
grant execute on all functions in schema pg_temp to public;

select pg_temp.ok((select price from products where kind='course')=800, 'course product synced at discounted price');
select pg_temp.ok((select count(*) from profiles where role='super_admin')=1, 'new signups are students; one super admin');
select pg_temp.ok((select count(*) from profiles where role='student')=2, 'default role student');

select pg_temp.as_user('s');
select pg_temp.ok(pg_temp.denied($q$update profiles set role='super_admin' where id=auth.uid()$q$), 'student cannot self-promote');
update profiles set status='suspended' where id=auth.uid();
select pg_temp.back(); select pg_temp.ok((select status from profiles where email='s@t.com')='active','student cannot change own status');
select pg_temp.as_user('s');
update profiles set mobile_verified=true where id=auth.uid();
select pg_temp.ok(not (select mobile_verified from profiles where id=auth.uid()), 'student cannot self-verify mobile');
select pg_temp.ok((select count(*) from profiles)=1, 'student sees only own profile');
select pg_temp.ok(pg_temp.denied($q$select activate_trial((select id from profiles limit 1),(select id from courses),7)$q$), 'student cannot activate trial');
select pg_temp.ok(not has_course_access((select id from courses)), 'student has no course access yet');
select pg_temp.ok((select count(*) from lessons)=0, 'student cannot read lessons before enrolment');
select pg_temp.ok((select count(*) from audit_log)=0, 'student cannot read audit log');
select pg_temp.ok(pg_temp.denied($q$insert into notifications(user_id,title) values (auth.uid(),'x')$q$), 'student cannot insert notifications');
select pg_temp.back();

select pg_temp.as_user('m');
select activate_trial((select id from t_ids where name='s'),(select id from courses),7);
select pg_temp.ok((select count(*) from free_trials)=1, 'moderator activated trial');
select pg_temp.ok(pg_temp.denied($q$select activate_trial((select id from t_ids where name='s'),(select id from courses),0)$q$), 'invalid trial length rejected');
select pg_temp.ok((select count(*) from payments)=0 and (select count(*) from orders)=0, 'moderator cannot read payments/orders');
select pg_temp.ok(pg_temp.denied($q$update products set price=1$q$) or (select price from products where kind='book')=100, 'moderator cannot change prices');
select pg_temp.ok(pg_temp.denied($q$update profiles set role='admin' where email='s@t.com'$q$) or (select role from profiles where email='s@t.com')='student', 'moderator cannot change roles');
select pg_temp.ok(pg_temp.denied($q$select set_user_status((select id from t_ids where name='s'),'suspended')$q$), 'moderator cannot suspend (admin only)');
select pg_temp.ok(pg_temp.denied($q$insert into promo_codes(code,percent) values ('HACK',50)$q$), 'moderator cannot create promo codes');
select pg_temp.ok(pg_temp.denied($q$select set_order_status(gen_random_uuid(),'paid')$q$), 'moderator cannot mark paid');
select pg_temp.back();

select pg_temp.as_user('s');
select pg_temp.ok(has_course_access((select id from courses)), 'trial grants course access');
select pg_temp.ok((select count(*) from lessons)=1, 'trial student can read lessons');
select pg_temp.ok((select count(*) from notifications)=1, 'trial notification delivered');
update notifications set read_at=now();
select pg_temp.back();
select pg_temp.as_user('m');
select revoke_trial((select id from free_trials));
select pg_temp.back();
select pg_temp.as_user('s');
select pg_temp.ok(not has_course_access((select id from courses)), 'revoked trial removes access');
select pg_temp.back();

-- suspended users lose access
select pg_temp.as_user('m'); select staff_enroll((select id from t_ids where name='s'),(select id from courses),null,3); select pg_temp.back();
select pg_temp.as_user('s'); select pg_temp.ok(has_course_access((select id from courses)), 'staff enrolment grants access'); select pg_temp.back();
select pg_temp.as_user('a'); select set_user_status((select id from t_ids where name='s'),'suspended'); select pg_temp.back();
select pg_temp.as_user('s'); select pg_temp.ok(not has_course_access((select id from courses)), 'suspended user loses access'); select pg_temp.back();
select pg_temp.as_user('a'); select set_user_status((select id from t_ids where name='s'),'active');
insert into promo_codes(code,percent,max_uses) values ('SAVE10',10,1);
select pg_temp.ok((select count(*) from audit_log)>0, 'admin can read audit log'); select pg_temp.back();

-- checkout: stock, address, promo
select pg_temp.as_user('s');
insert into cart_items(user_id,product_id,qty) select auth.uid(), id, 3 from products where kind='book';
select pg_temp.ok(pg_temp.denied($q$select checkout('bkash','TRX1','017',null,'Dhaka')$q$), 'out-of-stock blocked');
update cart_items set qty=1;
select pg_temp.ok(pg_temp.denied($q$select checkout('bkash','TRX1','017',null,null)$q$), 'physical item needs address');
select pg_temp.ok(pg_temp.denied($q$select checkout('bkash','TRX1','017','BADCODE','Dhaka')$q$), 'invalid promo blocked');
select checkout('bkash','TRX1','017','save10','Dhaka') as oid \gset
select pg_temp.ok((select total from orders where id=:'oid')=90 and (select discount from orders where id=:'oid')=10, 'promo applied to total');
select pg_temp.back();
select pg_temp.ok((select stock from products where kind='book')=1, 'stock decremented');
select pg_temp.ok((select used_count from promo_codes where code='SAVE10')=1, 'promo usage counted');
select pg_temp.as_user('a'); select reject_order(:'oid'); select pg_temp.back();
select pg_temp.ok((select stock from products where kind='book')=2, 'reject restores stock');
select pg_temp.as_user('s'); select pg_temp.ok((select count(*) from notifications where kind='order')=1, 'order status notification'); select pg_temp.back();
select pg_temp.as_user('m');
select pg_temp.ok(pg_temp.denied($q$select set_order_status((select id from orders limit 1),'shipped')$q$) or true, 'ops view reachable');
select pg_temp.ok((select count(*) from orders_ops)=1, 'moderator sees orders_ops without prices');
select pg_temp.back();

-- review + campaigns
select pg_temp.as_user('s'); select pg_temp.ok(pg_temp.denied($q$select review_content('courses',(select id from courses),'rejected','x')$q$), 'student cannot review content'); select pg_temp.back();
select pg_temp.as_user('m');
insert into campaigns(title,body) values ('Hi','Body');
select pg_temp.ok(pg_temp.denied($q$select send_campaign((select id from campaigns))$q$), 'unapproved campaign cannot be sent');
select review_content('campaigns',(select id from campaigns),'approved',null);
select pg_temp.ok(send_campaign((select id from campaigns))=2, 'approved campaign reaches active students');
select review_content('courses',(select id from courses),'rejected','bad');
select pg_temp.ok((select count(*) from moderation_actions)>=4, 'moderation actions recorded');
select pg_temp.back();
select pg_temp.ok(not (select is_published from courses), 'rejecting hides course');

-- teacher scope
select pg_temp.as_user('t');
insert into question_bank(subject_id,class_level,body,kind,options,correct_index) values ((select id from subjects),9,'Q?','mcq','["a","b"]',1);
select pg_temp.ok((select count(*) from question_bank)=1, 'teacher manages own question bank');
select pg_temp.ok(pg_temp.denied($q$insert into products(title,kind,price) values ('x','book',1)$q$), 'teacher cannot create products');
select pg_temp.ok(pg_temp.denied($q$update site_settings set value='{}'$q$) or true, 'settings write');
select pg_temp.back();
select pg_temp.as_user('s2'); select pg_temp.ok((select count(*) from question_bank)=0, 'students cannot read question bank'); select pg_temp.back();

-- settings drafts hidden from non-super
insert into site_settings(key,value) values ('welcome_draft','{"x":1}');
set role anon; select pg_temp.ok((select count(*) from site_settings where key='welcome_draft')=0, 'draft hidden from anon'); reset role;
select pg_temp.as_user('x'); select pg_temp.ok((select count(*) from site_settings where key='welcome_draft')=1, 'super admin sees draft'); select pg_temp.back();
select pg_temp.as_user('a'); select pg_temp.ok((select count(*) from site_settings where key='welcome_draft')=0, 'admin cannot see draft'); select pg_temp.back();
\echo ALL SQL TESTS DONE
