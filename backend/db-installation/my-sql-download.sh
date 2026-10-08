#!/usr/bin/env bash
set -euo pipefail

## Installation script for MySQL on the remote server
sudo apt-get update
sudo apt-get install --yes mysql-server openssl
sudo systemctl enable --now mysql

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
database_password="$(openssl rand -hex 32)"
client_config_dir="${HOME:?}/.config/project_2"
client_config="${client_config_dir}/mysql.cnf"

sudo mysql --batch <<SQL
CREATE DATABASE IF NOT EXISTS project_2_db
	CHARACTER SET utf8mb4
	COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'project_2_app'@'localhost'
	IDENTIFIED BY '${database_password}';
ALTER USER 'project_2_app'@'localhost'
	IDENTIFIED BY '${database_password}';
GRANT SELECT, INSERT, UPDATE, DELETE, CREATE TEMPORARY TABLES
	ON project_2_db.*
	TO 'project_2_app'@'localhost';
SQL

sudo mysql --database=project_2_db < "${script_dir}/../db-design/create-tables.sql"

mkdir -p "${client_config_dir}"
chmod 700 "${client_config_dir}"
umask 077
printf '[client]\nuser=project_2_app\npassword=%s\nhost=localhost\n' \
	"${database_password}" > "${client_config}"
chmod 600 "${client_config}"

printf 'Database and schema are ready. MySQL client credentials: %s\n' "${client_config}"
 