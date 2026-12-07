-- Initialize development, integration-test, and E2E PostgreSQL databases with PostGIS and uuid-ossp

SELECT 'CREATE DATABASE farmer_connect'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'farmer_connect')\gexec

SELECT 'CREATE DATABASE farmer_connect_test'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'farmer_connect_test')\gexec

SELECT 'CREATE DATABASE farmer_connect_e2e'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'farmer_connect_e2e')\gexec

\c farmer_connect
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

\c farmer_connect_test
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

\c farmer_connect_e2e
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
