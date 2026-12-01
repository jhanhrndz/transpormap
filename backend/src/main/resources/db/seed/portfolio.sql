SELECT set_config('search_path', format('pg_catalog,transpormap_private,%I', n.nspname), true)
FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'postgis';

WITH people(id, alias, role) AS (VALUES
    ('11000000-0000-4000-8000-000000000001'::uuid, 'Lucía · Transportista', 'USER'),
    ('11000000-0000-4000-8000-000000000002'::uuid, 'Mateo · Moderación', 'ADMIN'),
    ('11000000-0000-4000-8000-000000000003'::uuid, 'Visita de portafolio', 'USER'),
    ('11000000-0000-4000-8000-000000000004'::uuid, 'María Gómez', 'USER'),
    ('11000000-0000-4000-8000-000000000005'::uuid, 'Andrés Rojas', 'USER'),
    ('11000000-0000-4000-8000-000000000006'::uuid, 'Camila Ortiz', 'USER')
)
INSERT INTO tm_account(id, issuer, subject, alias, state, role)
SELECT id, 'urn:transpormap:local', id::text, alias, 'ACTIVE', role FROM people
ON CONFLICT (id) DO NOTHING;

INSERT INTO tm_local_credential(account_id, email, password_hash) VALUES
    ('11000000-0000-4000-8000-000000000001', 'transportista@demo.invalid', '$argon2id$v=19$m=19456,t=2,p=1$ZHuAmdJi2/OdbX3gVS+T5w$wQQHlD99n5jqCOvFrexIwvhIJwr6buFN5m5+cXhHcPw'),
    ('11000000-0000-4000-8000-000000000002', 'moderador@demo.invalid', '$argon2id$v=19$m=19456,t=2,p=1$SJsne3vHDcAC2sAUKZRCuA$6x5sHwzb4q0gkOACFknuhaU/jqiMB0LL9HivVeFERco'),
    ('11000000-0000-4000-8000-000000000003', 'reclutador@demo.invalid', '$argon2id$v=19$m=19456,t=2,p=1$gO9ZxTSEpMPdJ4MolnmisA$WmssDfn+ab6RARFE9j5wVlB0De+U1b8J5nCzBfaDu/k')
ON CONFLICT (account_id) DO UPDATE SET password_hash = EXCLUDED.password_hash
WHERE tm_local_credential.email = EXCLUDED.email AND tm_local_credential.password_hash LIKE '$2a$12$%';

WITH incidents(id, road, title, description, category, impact, severity, lon, lat, age) AS (VALUES
    ('22000000-0000-4000-8000-000000000001'::uuid, 'Cajamarca – Calarcá', 'Paso alternado en Cajamarca',
     'Cuadrilla de mantenimiento ocupa un carril en la salida hacia el Alto de La Línea.',
     'roadworks', 'partial', 'medium', -75.432, 4.447, interval '25 minutes'),
    ('22000000-0000-4000-8000-000000000002'::uuid, 'Ciénaga – Barranquilla', 'Baches cerca de Pueblo Viejo',
     'Dos baches profundos en el carril hacia Barranquilla, junto al acceso al casco urbano.',
     'poor_road', 'open', 'medium', -74.291, 10.984, interval '40 minutes'),
    ('22000000-0000-4000-8000-000000000003'::uuid, 'Bogotá – Villavicencio', 'Derrumbe cerca de Guayabetal',
     'Material de ladera cubre la calzada en el tramo de descenso hacia los Llanos.',
     'landslide_flood', 'closed', 'high', -73.816, 4.214, interval '10 minutes'),
    ('22000000-0000-4000-8000-000000000004'::uuid, 'Medellín – Bogotá', 'Lodo tras el aguacero en Cocorná',
     'El carril hacia Medellín tiene una franja de barro al salir de la curva. Los vehículos pesados están pasando uno por uno.',
     'landslide_flood', 'partial', 'high', -75.172, 6.063, interval '8 minutes'),
    ('22000000-0000-4000-8000-000000000005'::uuid, 'Medellín – Bogotá', 'Reparcheo a la salida de El Santuario',
     'Hay conos en el carril derecho hacia Marinilla. La cuadrilla deja pasar por el carril izquierdo.',
     'roadworks', 'partial', 'medium', -75.263, 6.139, interval '19 minutes'),
    ('22000000-0000-4000-8000-000000000006'::uuid, 'Medellín – Bogotá', 'Reductor dañado cerca de Doradal',
     'El borde del reductor quedó levantado en el sentido a Puerto Triunfo. Reducir antes de entrar al poblado.',
     'poor_road', 'open', 'low', -74.742, 5.901, interval '30 minutes'),
    ('22000000-0000-4000-8000-000000000007'::uuid, 'Bogotá – Villavicencio', 'Paso intermitente bajando de Chipaque',
     'Un vehículo averiado ocupa el carril de descenso. Están alternando el paso por el carril que quedó libre.',
     'partial_closure', 'partial', 'medium', -74.047, 4.444, interval '41 minutes'),
    ('22000000-0000-4000-8000-000000000008'::uuid, 'Bogotá – Villavicencio', 'Agua sobre la calzada en Cáqueza',
     'Se acumula agua en la parte baja del tramo, cerca del acceso al municipio. El carril derecho pierde visibilidad.',
     'landslide_flood', 'partial', 'medium', -73.949, 4.402, interval '52 minutes'),
    ('22000000-0000-4000-8000-000000000009'::uuid, 'Bogotá – Villavicencio', 'Revisión de gálibo en el acceso al túnel',
     'Hay personal verificando altura y dimensiones de la carga antes del ingreso hacia Villavicencio.',
     'freight_restriction', 'partial', 'medium', -73.691, 4.127, interval '63 minutes'),
    ('22000000-0000-4000-8000-000000000010'::uuid, 'Ibagué – Calarcá', 'Trabajo en juntas del puente cerca de Calarcá',
     'Señalización en ambos sentidos por una cuadrilla que revisa las juntas del puente. Paso alternado.',
     'roadworks', 'partial', 'medium', -75.642, 4.525, interval '74 minutes'),
    ('22000000-0000-4000-8000-000000000011'::uuid, 'Ibagué – Calarcá', 'Pavimento levantado en la salida de Ibagué',
     'La junta del carril lento tiene un desnivel marcado antes del enlace a la variante.',
     'poor_road', 'open', 'medium', -75.269, 4.42, interval '85 minutes'),
    ('22000000-0000-4000-8000-000000000012'::uuid, 'Ibagué – Calarcá', 'Camión inmovilizado en el ascenso',
     'Un camión quedó detenido en el carril lento del acceso al cruce de montaña. Hay señalización temporal.',
     'partial_closure', 'partial', 'medium', -75.542, 4.457, interval '96 minutes'),
    ('22000000-0000-4000-8000-000000000013'::uuid, 'Barranquilla – Cartagena', 'Entrada reducida cerca de Galapa',
     'Conos estrechan el carril derecho al acercarse a la entrada sur. Se mantiene un carril por sentido.',
     'roadworks', 'partial', 'low', -74.888, 10.897, interval '107 minutes'),
    ('22000000-0000-4000-8000-000000000014'::uuid, 'Barranquilla – Cartagena', 'Choque leve antes de Santa Catalina',
     'Los vehículos están fuera de la trayectoria principal, pero queda vidrio en el borde del carril hacia Cartagena.',
     'accident', 'open', 'medium', -75.286, 10.614, interval '118 minutes'),
    ('22000000-0000-4000-8000-000000000015'::uuid, 'Barranquilla – Cartagena', 'Hueco profundo junto al acceso de Bayunca',
     'El hueco está pegado a la línea del carril derecho. En sentido Cartagena se nota poco desde lejos.',
     'poor_road', 'open', 'medium', -75.397, 10.54, interval '129 minutes'),
    ('22000000-0000-4000-8000-000000000016'::uuid, 'Santa Marta – Barranquilla', 'Paso lento en la salida de Ciénaga',
     'Una fila de camiones ocupa el acceso a la vía principal mientras despejan la incorporación.',
     'partial_closure', 'partial', 'low', -74.251, 11.008, interval '140 minutes'),
    ('22000000-0000-4000-8000-000000000017'::uuid, 'Santa Marta – Barranquilla', 'Arena acumulada cerca de Tasajera',
     'Hay arena y grava suelta sobre el costado del carril hacia Barranquilla. La calzada sigue habilitada.',
     'poor_road', 'open', 'low', -74.339, 10.981, interval '151 minutes'),
    ('22000000-0000-4000-8000-000000000018'::uuid, 'Santa Marta – Barranquilla', 'Trabajo nocturno en el acceso al puente',
     'Una cuadrilla señalizó el hombro de la vía antes del puente. La aproximación a Barranquilla queda en un carril.',
     'roadworks', 'partial', 'medium', -74.744, 10.982, interval '162 minutes'),
    ('22000000-0000-4000-8000-000000000019'::uuid, 'Bogotá – Honda', 'Derrumbe menor después de Villeta',
     'Cayeron piedras pequeñas en la curva hacia Guaduas. El paso continúa por la parte despejada del carril.',
     'landslide_flood', 'partial', 'medium', -74.486, 5.02, interval '173 minutes'),
    ('22000000-0000-4000-8000-000000000020'::uuid, 'Bogotá – Honda', 'Bache en el acceso alto a Guaduas',
     'Hay un bache profundo junto a la cuneta en sentido Honda, antes de bajar al centro.',
     'poor_road', 'open', 'medium', -74.59, 5.074, interval '184 minutes'),
    ('22000000-0000-4000-8000-000000000021'::uuid, 'Bogotá – Honda', 'Cierre temporal en el enlace hacia Honda',
     'Están retirando un vehículo pesado atravesado en un acceso al enlace. La calzada está cerrada mientras maniobra la grúa.',
     'full_closure', 'closed', 'high', -74.73, 5.201, interval '195 minutes'),
    ('22000000-0000-4000-8000-000000000022'::uuid, 'Bogotá – Tunja', 'Obras de drenaje a la altura de Tocancipá',
     'El carril derecho está señalizado con conos cerca de la salida industrial. Se mantiene paso por el izquierdo.',
     'roadworks', 'partial', 'medium', -73.925, 4.975, interval '206 minutes'),
    ('22000000-0000-4000-8000-000000000023'::uuid, 'Bogotá – Tunja', 'Agua en el carril rápido cerca de Chocontá',
     'Se formó un charco ancho en el sentido a Tunja tras el aguacero. Se alcanza a ver desde la recta.',
     'landslide_flood', 'partial', 'medium', -73.687, 5.143, interval '217 minutes'),
    ('22000000-0000-4000-8000-000000000024'::uuid, 'Bogotá – Tunja', 'Golpe entre dos vehículos en Ventaquemada',
     'Los vehículos quedaron en la berma. Hay personal guiando el tránsito al acercarse a la curva.',
     'accident', 'open', 'medium', -73.514, 5.372, interval '18 minutes'),
    ('22000000-0000-4000-8000-000000000025'::uuid, 'Bucaramanga – San Gil', 'Reparación de pavimento al salir de Piedecuesta',
     'La cuadrilla fresó el carril derecho hacia el sur. Señalización temporal desde la salida del municipio.',
     'roadworks', 'partial', 'medium', -73.054, 6.978, interval '29 minutes'),
    ('22000000-0000-4000-8000-000000000026'::uuid, 'Bucaramanga – San Gil', 'Piedras sueltas en el descenso a Pescadero',
     'Hay piedras desprendidas en el borde del carril hacia el río. El tramo tiene poca visibilidad en las curvas.',
     'landslide_flood', 'partial', 'high', -73.009, 6.827, interval '40 minutes'),
    ('22000000-0000-4000-8000-000000000027'::uuid, 'Bucaramanga – San Gil', 'Restricción temporal para carga ancha',
     'Personal de obra coordina el paso de vehículos anchos por un tramo estrecho cerca de Aratoca.',
     'freight_restriction', 'partial', 'medium', -73.021, 6.693, interval '51 minutes'),
    ('22000000-0000-4000-8000-000000000028'::uuid, 'Cali – Buenaventura', 'Material suelto cerca de Loboguerrero',
     'Hay tierra húmeda al pie del talud y reducción de carril en sentido al puerto.',
     'landslide_flood', 'partial', 'high', -76.682, 3.753, interval '62 minutes'),
    ('22000000-0000-4000-8000-000000000029'::uuid, 'Cali – Buenaventura', 'Mantenimiento antes del acceso a Cisneros',
     'Se está reemplazando una defensa metálica. El carril junto al talud tiene una sección acordonada.',
     'roadworks', 'partial', 'medium', -76.764, 3.766, interval '73 minutes'),
    ('22000000-0000-4000-8000-000000000030'::uuid, 'Cali – Buenaventura', 'Pavimento irregular al paso por Córdoba',
     'Se ven parches desnivelados y una zanja al borde del carril que va hacia Buenaventura.',
     'poor_road', 'open', 'medium', -76.95, 3.858, interval '84 minutes'),
    ('22000000-0000-4000-8000-000000000031'::uuid, 'Cali – Popayán', 'Intersección con paso alternado en Jamundí',
     'La entrada desde la Panamericana tiene el carril derecho cerrado por mantenimiento del separador.',
     'roadworks', 'partial', 'medium', -76.521, 3.264, interval '95 minutes'),
    ('22000000-0000-4000-8000-000000000032'::uuid, 'Cali – Popayán', 'Choque en acceso a Santander de Quilichao',
     'Dos vehículos quedaron detenidos junto al ingreso al municipio. El tránsito en sentido sur está lento.',
     'accident', 'partial', 'medium', -76.479, 3.02, interval '106 minutes'),
    ('22000000-0000-4000-8000-000000000033'::uuid, 'Cali – Popayán', 'Fisuras y hundimiento antes de Piendamó',
     'La zona más hundida está entre el eje de la calzada y la cuneta. Los camiones bajan despacio en ambos sentidos.',
     'poor_road', 'open', 'medium', -76.528, 2.647, interval '117 minutes'),
    ('22000000-0000-4000-8000-000000000034'::uuid, 'Pasto – Ipiales', 'Lluvia y desprendimiento en el tramo de Tangua',
     'Hay tierra recién caída en el carril hacia Ipiales. Se observa maquinaria en el costado.',
     'landslide_flood', 'partial', 'high', -77.402, 1.094, interval '128 minutes'),
    ('22000000-0000-4000-8000-000000000035'::uuid, 'Pasto – Ipiales', 'Paso restringido por reparación cerca de Imués',
     'El acceso tiene conos y paso alternado durante la reparación de un borde de calzada.',
     'roadworks', 'partial', 'medium', -77.495, 1.062, interval '139 minutes'),
    ('22000000-0000-4000-8000-000000000036'::uuid, 'Pasto – Ipiales', 'Control temporal a carga de gran tamaño',
     'La fila para vehículos de carga ancha comienza antes del enlace hacia Ipiales. Los demás vehículos siguen pasando.',
     'freight_restriction', 'partial', 'medium', -77.637, 0.844, interval '150 minutes')
)
INSERT INTO tm_alert(id, author_id, client_report_id, idempotency_key, request_hash,
                     title, description, category, impact, severity, location, observed_at,
                     received_at, expires_at, photo_intent, road_name)
SELECT id,
       (CASE WHEN right(id::text, 3)::integer <= 3 THEN '11000000-0000-4000-8000-000000000001'
             ELSE '11000000-0000-4000-8000-00000000000' || (4 + right(id::text, 3)::integer % 3)
        END)::uuid, id, id::text,
       encode(sha256(convert_to(description, 'UTF8')), 'hex'),
       title, description, category, impact, severity, ST_SetSRID(ST_MakePoint(lon, lat), 4326),
       now() - age, now(), now() - age +
           CASE WHEN category IN ('roadworks', 'poor_road') THEN interval '72 hours' ELSE interval '24 hours' END,
       'none', road
FROM incidents
ON CONFLICT (id) DO UPDATE SET
    observed_at = EXCLUDED.observed_at,
    received_at = EXCLUDED.received_at,
    expires_at = EXCLUDED.expires_at,
    expired_at = NULL
WHERE tm_alert.author_id = EXCLUDED.author_id
  AND tm_alert.client_report_id = EXCLUDED.client_report_id
  AND tm_alert.idempotency_key = EXCLUDED.idempotency_key
  AND tm_alert.request_hash = EXCLUDED.request_hash
  AND tm_alert.removed_at IS NULL
  AND tm_alert.closed_at IS NULL;

UPDATE tm_alert SET closed_at = observed_at + interval '10 minutes', closure_reason = 'author_closed', closed_by = author_id
WHERE id IN ('22000000-0000-4000-8000-000000000031'::uuid,
             '22000000-0000-4000-8000-000000000032'::uuid,
             '22000000-0000-4000-8000-000000000033'::uuid)
  AND client_report_id = id AND idempotency_key = id::text
  AND request_hash = encode(sha256(convert_to(description, 'UTF8')), 'hex')
  AND removed_at IS NULL AND closed_at IS NULL AND expired_at IS NULL;
