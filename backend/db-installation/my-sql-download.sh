#!/usr/bin/env bash
set -euo pipefail

## Installation script for MySQL on the remote server
sudo apt-get update
sudo apt-get install --yes mysql-server
sudo systemctl enable --now mysql
sudo mysql_secure_installation
 