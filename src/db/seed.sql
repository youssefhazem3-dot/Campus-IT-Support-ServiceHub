-- Reference categories and initial sample tickets.
-- Prepared user accounts are inserted programmatically with unique random salts
-- and scrypt verifiers inside the same initial schema/seed transaction.

INSERT OR IGNORE INTO categories (code, label, description) VALUES
  ('lab_computer', 'Lab Computer', 'Desktop workstations, monitors, keyboards, and lab hardware'),
  ('campus_wifi', 'Campus Wi-Fi', 'Wireless network connectivity, Eduroam, and access points'),
  ('projector', 'Classroom Projector', 'Projectors, HDMI cables, smart boards, and AV controls'),
  ('software', 'Lab Software', 'IDEs, compilers, OS licensing, and lab software packages'),
  ('network_port', 'Wired Network / Ethernet', 'Lab wall jacks, switches, and wired LAN connections'),
  ('other', 'Other IT Equipment', 'Printers, card readers, and general campus IT hardware');
