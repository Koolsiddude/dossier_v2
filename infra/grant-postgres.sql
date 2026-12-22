-- Run with psql as the Entra administrator on the postgres database.
-- Supply app_role and app_oid from the runtime identity, not the CI identity.
\set ON_ERROR_STOP on
SELECT pgaadauth_create_principal_with_oid(:'app_role', :'app_oid', 'service', false, false)
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'app_role');

SELECT EXISTS (
  SELECT FROM pgaadauth_list_principals(false)
  WHERE rolename = :'app_role' AND lower(objectid::text) = lower(:'app_oid')
) AS correct_identity \gset
\if :correct_identity
  GRANT CONNECT ON DATABASE dossier TO :"app_role";
  \connect dossier
  CREATE EXTENSION IF NOT EXISTS citext;
  GRANT USAGE, CREATE ON SCHEMA public TO :"app_role";
\else
  \echo 'Refusing to grant access: the database role does not match the runtime identity.'
  DO $$ BEGIN RAISE EXCEPTION 'Incorrect managed identity binding'; END $$;
\endif
