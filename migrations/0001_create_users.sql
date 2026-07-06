-- ============================================================
-- Migration: 0001_initial_schema.sql
-- Database:  Cloudflare D1 (SQLite-compatible)
-- Run with:  wrangler d1 execute <DB_NAME> --file=migrations/0001_initial_schema.sql
-- ============================================================

-- ------------------------------------------------------------
-- Reference / Static Tables
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS Template (
    template_id   TEXT PRIMARY KEY,          -- UUID via lower(hex(randomblob(16)))
    template_name VARCHAR(255) NOT NULL UNIQUE,
    description   TEXT,
    category      TEXT,                      
    use_cases     TEXT,
    tech_stack    VARCHAR(255),
    created_at    DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Boilerplate_Option (
    option_id   TEXT PRIMARY KEY,            -- UUID via lower(hex(randomblob(16)))
    option_name VARCHAR(255) NOT NULL UNIQUE,
    description TEXT,
    created_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS Storage_Resource_Type (
    storage_type_id TEXT PRIMARY KEY,        -- UUID via lower(hex(randomblob(16)))
    storage_name    VARCHAR(255) NOT NULL UNIQUE,
    description     TEXT,
    created_at      DATETIME NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------
-- Transactional Tables
-- ------------------------------------------------------------

CREATE TABLE IF NOT EXISTS User (
    user_id  TEXT PRIMARY KEY,               -- UUID via lower(hex(randomblob(16)))
    name     VARCHAR(255) NOT NULL,
    email_id VARCHAR(255) NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS Project (
    project_id   TEXT PRIMARY KEY,           -- UUID via lower(hex(randomblob(16)))
    user_id      TEXT NOT NULL,
    template_id  TEXT NOT NULL,
    project_name VARCHAR(255) NOT NULL,
    created_at   DATETIME NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id)    REFERENCES User(user_id),
    FOREIGN KEY (template_id) REFERENCES Template(template_id)
);

CREATE TABLE IF NOT EXISTS Project_Boilerplate_Option (
    id         TEXT PRIMARY KEY,             -- UUID via lower(hex(randomblob(16)))
    project_id TEXT NOT NULL,
    option_id  TEXT NOT NULL,
    enabled    INTEGER NOT NULL DEFAULT 0,   -- BOOLEAN → 0/1 in SQLite/D1
    created_at DATETIME NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES Project(project_id),
    FOREIGN KEY (option_id)  REFERENCES Boilerplate_Option(option_id)
);

CREATE TABLE IF NOT EXISTS Project_Environment (
    environment_id   TEXT PRIMARY KEY,       -- UUID via lower(hex(randomblob(16)))
    project_id       TEXT NOT NULL,
    environment_name VARCHAR(50) NOT NULL,   -- DEV | QA | UAT | PROD
    config           TEXT,                   -- JSON
    created_at       DATETIME NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES Project(project_id)
);

CREATE TABLE IF NOT EXISTS Project_Storage_Resource (
    id              TEXT PRIMARY KEY,        -- UUID via lower(hex(randomblob(16)))
    project_id      TEXT NOT NULL,
    storage_type_id TEXT NOT NULL,
    binding_name    VARCHAR(255),
    resource_name   VARCHAR(255),
    resource_id     VARCHAR(255),
    config          TEXT,                    -- JSON
    created_at      DATETIME NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (project_id)      REFERENCES Project(project_id),
    FOREIGN KEY (storage_type_id) REFERENCES Storage_Resource_Type(storage_type_id)
);

-- ------------------------------------------------------------
-- Indexes
-- ------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_project_user     ON Project(user_id);
CREATE INDEX IF NOT EXISTS idx_project_template ON Project(template_id);

CREATE INDEX IF NOT EXISTS idx_pbo_project ON Project_Boilerplate_Option(project_id);
CREATE INDEX IF NOT EXISTS idx_pbo_option  ON Project_Boilerplate_Option(option_id);

CREATE INDEX IF NOT EXISTS idx_env_project ON Project_Environment(project_id);
CREATE INDEX IF NOT EXISTS idx_psr_project ON Project_Storage_Resource(project_id);
CREATE INDEX IF NOT EXISTS idx_psr_storage ON Project_Storage_Resource(storage_type_id);