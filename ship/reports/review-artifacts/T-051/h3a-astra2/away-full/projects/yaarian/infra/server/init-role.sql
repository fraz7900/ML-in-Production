-- Run once, by the administrator, when the database directory is new: the server's own role and its database.
\getenv password YAARIAN_DB_PASSWORD
CREATE ROLE yaarian_server LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'password';
CREATE DATABASE yaarian OWNER yaarian_server;
