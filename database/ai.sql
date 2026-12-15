-- Additive migration. Run against the existing MediConnect schema.
CREATE TABLE IF NOT EXISTS ai_settings (
 id TINYINT PRIMARY KEY, enabled JSON NOT NULL, languages JSON NOT NULL
);
INSERT IGNORE INTO ai_settings VALUES (1,JSON_ARRAY('chat','find','report','assistant','booking'),JSON_ARRAY('en','bn','hi'));
CREATE TABLE IF NOT EXISTS ai_usage (
 id BIGINT AUTO_INCREMENT PRIMARY KEY, feature VARCHAR(16) NOT NULL,
 outcome VARCHAR(24) NOT NULL, tokens INT UNSIGNED DEFAULT 0,
 created TIMESTAMP DEFAULT CURRENT_TIMESTAMP, INDEX(created)
);
CREATE TABLE IF NOT EXISTS ai_consent (
 appointment INT PRIMARY KEY, granted BOOLEAN NOT NULL,
 updated TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY(appointment) REFERENCES appointments(id)
);
CREATE TABLE IF NOT EXISTS ai_notes (
 appointment INT PRIMARY KEY, body TEXT NOT NULL, sources JSON NOT NULL,
 approved_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 FOREIGN KEY(appointment) REFERENCES appointments(id)
);
CREATE TABLE IF NOT EXISTS ai_connection (
 id TINYINT PRIMARY KEY,
 owner INT NULL,
 encrypted VARBINARY(512),
 active BOOLEAN NOT NULL DEFAULT TRUE,
 revision INT UNSIGNED NOT NULL DEFAULT 0,
 verified_model VARCHAR(128),
 checked_at TIMESTAMP NULL,
 FOREIGN KEY(owner) REFERENCES admins(id)
);
INSERT IGNORE INTO ai_connection(id) VALUES(1);
