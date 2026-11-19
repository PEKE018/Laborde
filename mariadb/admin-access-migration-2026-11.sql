-- Migración idempotente para paneles creados antes de la invalidación de credenciales.
-- Ejecutar sobre la base existente después de hacer un backup.
-- No contiene credenciales ni modifica contenido municipal.

SET @credential_version_exists := (
    SELECT COUNT(*)
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'admin_users'
      AND COLUMN_NAME = 'credential_version'
);

SET @credential_version_sql := IF(
    @credential_version_exists = 0,
    'ALTER TABLE admin_users ADD COLUMN credential_version INT UNSIGNED NOT NULL DEFAULT 1 AFTER is_active',
    'SELECT 1'
);
PREPARE credential_version_statement FROM @credential_version_sql;
EXECUTE credential_version_statement;
DEALLOCATE PREPARE credential_version_statement;

CREATE TABLE IF NOT EXISTS admin_account_login_attempts (
    account_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    failures SMALLINT UNSIGNED NOT NULL DEFAULT 0,
    window_started_at DATETIME NOT NULL,
    locked_until DATETIME NULL,
    PRIMARY KEY (account_key),
    KEY idx_admin_account_login_lock (locked_until)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
