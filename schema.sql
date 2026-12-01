
CREATE TABLE IF NOT EXISTS archive_state (
  id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
  initialized TINYINT(1) NOT NULL DEFAULT 0,
  legacy_import_allowed TINYINT(1) NOT NULL DEFAULT 1,
  undo_record LONGTEXT NULL
) ENGINE=InnoDB
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

INSERT IGNORE INTO archive_state (id) VALUES (1);

CREATE TABLE IF NOT EXISTS archive_items (
  id VARCHAR(120) NOT NULL PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  subtitle VARCHAR(180) NOT NULL,
  province VARCHAR(40) NOT NULL,
  category VARCHAR(16) NOT NULL,
  description TEXT NOT NULL,
  viewer_description VARCHAR(4000) NOT NULL DEFAULT '',
  detail_url VARCHAR(1000) NOT NULL,
  model_path VARCHAR(500) NOT NULL DEFAULT '',
  KEY archive_items_province_category (province, category)
) ENGINE=InnoDB
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS viewer_sections (
  item_id VARCHAR(120) NOT NULL,
  section_order TINYINT UNSIGNED NOT NULL,
  title VARCHAR(120) NOT NULL,
  content TEXT NOT NULL,
  PRIMARY KEY (item_id, section_order),
  CONSTRAINT viewer_sections_item_fk
    FOREIGN KEY (item_id) REFERENCES archive_items (id) ON DELETE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS item_hotspots (
  item_id VARCHAR(120) NOT NULL,
  hotspot_order TINYINT UNSIGNED NOT NULL,
  title VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  hotspot_type VARCHAR(16) NOT NULL DEFAULT 'number',
  media_url VARCHAR(1000) NOT NULL DEFAULT '',
  position_x DOUBLE NOT NULL,
  position_y DOUBLE NOT NULL,
  position_z DOUBLE NOT NULL,
  normal_x DOUBLE NOT NULL,
  normal_y DOUBLE NOT NULL,
  normal_z DOUBLE NOT NULL,
  PRIMARY KEY (item_id, hotspot_order),
  CONSTRAINT item_hotspots_item_fk
    FOREIGN KEY (item_id) REFERENCES archive_items (id) ON DELETE CASCADE
) ENGINE=InnoDB
  DEFAULT CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
