CREATE DATABASE IF NOT EXISTS pasccah_demo
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE pasccah_demo;

CREATE TABLE IF NOT EXISTS artifacts (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(150) NOT NULL,
  province VARCHAR(100) NOT NULL,
  category VARCHAR(60) NOT NULL,
  description TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO artifacts (name, province, category, description)
SELECT 'Solibao', 'Benguet', 'Artifact',
       'A traditional drum used in music and community celebrations.'
WHERE NOT EXISTS (
  SELECT 1 FROM artifacts WHERE name = 'Solibao' AND province = 'Benguet'
);
