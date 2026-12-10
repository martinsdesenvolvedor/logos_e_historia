-- Contagem + hash por tabela (nenhum valor e exibido). :EXCL lista de chaves JSON a excluir (colunas que a migration altera/adiciona).
select 'category' t,count(*),md5(coalesce(string_agg((to_jsonb(x)-'icon')::text,'|' order by id),'')) from articles_category x union all
select 'theme',count(*),md5(coalesce(string_agg((to_jsonb(x)-'youtube_playlist_url'-'cover_asset_id'-'cover_alt'-'cover_credit')::text,'|' order by id),'')) from articles_theme x union all
select 'article',count(*),md5(coalesce(string_agg((to_jsonb(x)-'episode_number'-'article_number'-'youtube_season'-'youtube_episode'-'cover_asset_id'-'cover_credit')::text,'|' order by id),'')) from articles_article x union all
select 'article_numbers(id:numero)',count(*),md5(coalesce(string_agg(id||':'||coalesce((to_jsonb(x)->>'episode_number'),(to_jsonb(x)->>'article_number')),'|' order by id),'')) from articles_article x union all
select 'comment',count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'|' order by id),'')) from articles_comment x union all
select 'articleview',count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'|' order by id),'')) from articles_articleview x union all
select 'contact',count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'|' order by id),'')) from articles_contactmessage x union all
select 'newsletter',count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'|' order by id),'')) from articles_newslettersubscriber x union all
select 'auth_user',count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'|' order by id),'')) from auth_user x union all
select 'authtoken',count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'|' order by key),'')) from authtoken_token x union all
select 'user_perms',count(*),md5(coalesce(string_agg(user_id||':'||permission_id,'|' order by id),'')) from auth_user_user_permissions union all
select 'user_groups',count(*),md5(coalesce(string_agg(user_id||':'||group_id,'|' order by id),'')) from auth_user_groups union all
select 'admin_log',count(*),md5(coalesce(string_agg(to_jsonb(x)::text,'|' order by id),'')) from django_admin_log x
order by 1;
