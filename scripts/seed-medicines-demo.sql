-- DEMO DATA for the customer app's medicine directory (migration 029).
-- Load into the DEV project only (ypfhudxxyrdskgbikkys). Prices are SAMPLE
-- values for testing the UI, not real MRPs. Replace with the pharmacy's own
-- stock list (scripts/import-medicines.mjs) before launch, then:
--   DELETE FROM app_medicines WHERE source = 'demo';

INSERT INTO app_medicines (brand_name, composition, form, pack_size, manufacturer, mrp, selling_price, in_stock, rx_required, drug_schedule, source) VALUES
('Dolo 650',          'Paracetamol 650mg',                    'tablet',  'strip of 15 tablets', 'Micro Labs',        34.00,  32.00, true,  false, NULL, 'demo'),
('Calpol 650',        'Paracetamol 650mg',                    'tablet',  'strip of 15 tablets', 'GSK',               33.00,  NULL,  true,  false, NULL, 'demo'),
('Pacimol 650',       'Paracetamol 650mg',                    'tablet',  'strip of 15 tablets', 'Ipca',              28.00,  26.50, true,  false, NULL, 'demo'),
('Pan 40',            'Pantoprazole 40mg',                    'tablet',  'strip of 15 tablets', 'Alkem',            155.00,  NULL,  false, true,  'H',  'demo'),
('Pantop 40',         'Pantoprazole 40mg',                    'tablet',  'strip of 15 tablets', 'Aristo',           112.00, 106.75, true,  true,  'H',  'demo'),
('Pantocid 40',       'Pantoprazole 40mg',                    'tablet',  'strip of 15 tablets', 'Sun Pharma',       160.00,  NULL,  true,  true,  'H',  'demo'),
('Azithral 500',      'Azithromycin 500mg',                   'tablet',  'strip of 5 tablets',  'Alembic',          119.00,  NULL,  true,  true,  'H',  'demo'),
('Azee 500',          'Azithromycin 500mg',                   'tablet',  'strip of 5 tablets',  'Cipla',            117.00, 111.00, true,  true,  'H',  'demo'),
('Augmentin 625 Duo', 'Amoxycillin 500mg + Clavulanic Acid 125mg', 'tablet', 'strip of 10 tablets', 'GSK',          223.00,  NULL,  true,  true,  'H',  'demo'),
('Moxikind-CV 625',   'Amoxycillin 500mg + Clavulanic Acid 125mg', 'tablet', 'strip of 10 tablets', 'Mankind',      190.00, 180.00, true,  true,  'H',  'demo'),
('Thyronorm 50',      'Thyroxine 50mcg',                      'tablet',  'bottle of 100 tablets','Abbott',          180.00, 171.00, true,  true,  'H',  'demo'),
('Eltroxin 50',       'Thyroxine 50mcg',                      'tablet',  'bottle of 100 tablets','GSK',             165.00,  NULL,  true,  true,  'H',  'demo'),
('Glycomet 500',      'Metformin 500mg',                      'tablet',  'strip of 20 tablets', 'USV',               34.00,  NULL,  true,  true,  'H',  'demo'),
('Glyciphage 500',    'Metformin 500mg',                      'tablet',  'strip of 20 tablets', 'Franco-Indian',     22.00,  21.00, true,  true,  'H',  'demo'),
('Telma 40',          'Telmisartan 40mg',                     'tablet',  'strip of 15 tablets', 'Glenmark',         231.00,  NULL,  true,  true,  'H',  'demo'),
('Telsar 40',         'Telmisartan 40mg',                     'tablet',  'strip of 15 tablets', 'Sun Pharma',       109.00, 104.00, true,  true,  'H',  'demo'),
('Atorva 10',         'Atorvastatin 10mg',                    'tablet',  'strip of 15 tablets', 'Zydus',            105.00,  NULL,  true,  true,  'H',  'demo'),
('Storvas 10',        'Atorvastatin 10mg',                    'tablet',  'strip of 15 tablets', 'Sun Pharma',        98.00,  93.00, true,  true,  'H',  'demo'),
('Montair LC',        'Montelukast 10mg + Levocetirizine 5mg','tablet',  'strip of 10 tablets', 'Cipla',            230.00,  NULL,  true,  true,  'H',  'demo'),
('Montek LC',         'Montelukast 10mg + Levocetirizine 5mg','tablet',  'strip of 10 tablets', 'Sun Pharma',       199.00, 189.00, true,  true,  'H',  'demo'),
('Cetzine',           'Cetirizine 10mg',                      'tablet',  'strip of 10 tablets', 'Dr. Reddy''s',      22.00,  NULL,  true,  false, NULL, 'demo'),
('Okacet',            'Cetirizine 10mg',                      'tablet',  'strip of 10 tablets', 'Cipla',             18.00,  17.00, true,  false, NULL, 'demo'),
('Allegra 120',       'Fexofenadine 120mg',                   'tablet',  'strip of 10 tablets', 'Sanofi',           215.00,  NULL,  true,  false, NULL, 'demo'),
('Fexova 120',        'Fexofenadine 120mg',                   'tablet',  'strip of 10 tablets', 'Ipca',             124.00, 118.00, true,  false, NULL, 'demo'),
('Shelcal 500',       'Calcium 500mg + Vitamin D3 250IU',     'tablet',  'strip of 15 tablets', 'Torrent',          125.00, 119.00, true,  false, NULL, 'demo'),
('Digene',            'Magaldrate + Simethicone',             'gel',     'bottle of 200 ml',    'Abbott',           150.00,  NULL,  true,  false, NULL, 'demo'),
('Becosules',         'Vitamin B-complex + Vitamin C',        'capsule', 'strip of 20 capsules','Pfizer',            49.00,  NULL,  true,  false, NULL, 'demo'),
('Electral',          'Oral Rehydration Salts (WHO)',         'powder',  'sachet of 21.8 g',    'FDC',               22.00,  NULL,  true,  false, NULL, 'demo'),
('Benadryl Cough',    'Diphenhydramine + Ammonium Chloride',  'syrup',   'bottle of 150 ml',    'Kenvue',           140.00,  NULL,  true,  false, NULL, 'demo'),
('Volini Gel',        'Diclofenac + Methyl Salicylate + Menthol', 'gel', 'tube of 75 g',        'Sun Pharma',       265.00, 252.00, true,  false, NULL, 'demo');
