
import http from 'http';
import fs from 'fs';
import path from 'path';
import db from './src/db.js';
import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = process.env.PORT || 3000;

const sessions = new Map();
const SESSION_DURATION = 24 * 60 * 60 * 1000;

// -------------------- HELPERS --------------------

function send(res, status, data, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    ...extraHeaders
  });
  res.end(JSON.stringify(data));
}

function getSession(req) {
  const cookies = (req.headers.cookie || '').split(';');
  const cookie = cookies.find(c => c.trim().startsWith('dd_session='));

  if (!cookie) return null;

  const sessionId = cookie.trim().slice('dd_session='.length);
  const session = sessions.get(sessionId);

  if (!session) return null;

  if (Date.now() > session.expiresAt) {
    sessions.delete(sessionId);
    return null;
  }

  return session;
}

function requireLogin(req, res) {
  const session = getSession(req);

  if (!session) {
    send(res, 401, {
      success: false,
      message: 'Please log in first.'
    });
    return null;
  }

  return session;
}

function requireAdmin(req, res) {
  const session = requireLogin(req, res);

  if (!session) return null;

  if (session.role !== 'ADMIN') {
    send(res, 403, {
      success: false,
      message: 'Admin access required.'
    });
    return null;
  }

  return session;
}

async function readBody(req) {
  let body = '';

  for await (const chunk of req) {
    body += chunk;

    if (body.length > 1024 * 1024) {
      throw new Error('Request body is too large.');
    }
  }

  return JSON.parse(body || '{}');
}

function locationSelect() {
  return `
    SELECT
      CAST(location_id AS CHAR) AS id,
      city_name AS name,
      state_name AS state,
      country,
      latitude AS lat,
      longitude AS lon,
      category,
      notes
    FROM locations
  `;
}

// -------------------- SERVER --------------------

const server = http.createServer(async (req, res) => {
  try {
    const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
    const pathname = parsedUrl.pathname;
    const method = req.method;

    // CORS for optional Vite development server
    const allowedOrigins = [
      'http://localhost:5173',
      'http://127.0.0.1:5173'
    ];

    const origin = req.headers.origin;

    if (allowedOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }

    res.setHeader(
      'Access-Control-Allow-Methods',
      'GET, POST, PUT, DELETE, OPTIONS'
    );
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type'
    );

    if (method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // -------------------- AUTH --------------------

    if (pathname === '/api/auth/signup' && method === 'POST') {
      const { username, password } = await readBody(req);

      if (
        typeof username !== 'string' ||
        typeof password !== 'string' ||
        username.trim().length < 3 ||
        password.length < 6
      ) {
        return send(res, 400, {
          success: false,
          message: 'Username must have at least 3 characters and password at least 6.'
        });
      }

      const name = username.trim();

      const [existing] = await db.execute(
        'SELECT user_id FROM users WHERE name = ?',
        [name]
      );

      if (existing.length) {
        return send(res, 409, {
          success: false,
          message: 'Username already exists.'
        });
      }

      const hash = await bcrypt.hash(password, 10);

      const [result] = await db.execute(
        `INSERT INTO users (role_id, name, email, password_hash)
         VALUES (
           (SELECT role_id FROM roles WHERE role_name = 'USER'),
           ?, ?, ?
         )`,
        [
          name,
          `${name.toLowerCase()}@deshdekho.local`,
          hash
        ]
      );

      return send(res, 201, {
        success: true,
        message: 'Account created successfully!',
        userId: result.insertId
      });
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const { username, password } = await readBody(req);

      if (!username || !password) {
        return send(res, 400, {
          success: false,
          message: 'Username and password are required.'
        });
      }

      const [users] = await db.execute(
        `SELECT u.user_id, u.name, u.password_hash, r.role_name
         FROM users u
         JOIN roles r ON u.role_id = r.role_id
         WHERE u.name = ? AND u.is_active = 1`,
        [username.trim()]
      );

      if (
        !users.length ||
        !(await bcrypt.compare(password, users[0].password_hash))
      ) {
        return send(res, 401, {
          success: false,
          message: 'Invalid username or password.'
        });
      }

      const user = users[0];
      const sessionId = crypto.randomBytes(32).toString('hex');

      sessions.set(sessionId, {
        userId: user.user_id,
        username: user.name,
        role: user.role_name,
        expiresAt: Date.now() + SESSION_DURATION
      });

      const secure = process.env.NODE_ENV === 'production'
        ? '; Secure'
        : '';

      return send(
        res,
        200,
        {
          success: true,
          message: 'Login successful!',
          user: {
            userId: user.user_id,
            username: user.name,
            role: user.role_name
          }
        },
        {
          'Set-Cookie':
            `dd_session=${sessionId}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400${secure}`
        }
      );
    }

    // Verify the browser's existing session
    if (pathname === '/api/auth/me' && method === 'GET') {
      const session = getSession(req);

      if (!session) {
        return send(res, 401, {
          success: false,
          message: 'Not logged in.'
        });
      }

      return send(res, 200, {
        success: true,
        user: {
          userId: session.userId,
          username: session.username,
          role: session.role
        }
      });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const cookie = (req.headers.cookie || '')
        .split(';')
        .find(c => c.trim().startsWith('dd_session='));

      if (cookie) {
        const sessionId = cookie.trim().slice('dd_session='.length);
        sessions.delete(sessionId);
      }

      return send(
        res,
        200,
        {
          success: true,
          message: 'Logged out successfully.'
        },
        {
          'Set-Cookie':
            'dd_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'
        }
      );
    }

    // -------------------- LOCATIONS --------------------

    if (pathname === '/api/locations' && method === 'GET') {
      const [locations] = await db.execute(
        locationSelect() + ' WHERE is_active = 1 ORDER BY city_name'
      );

      return send(res, 200, locations);
    }

    if (pathname === '/api/locations' && method === 'POST') {
      const session = requireAdmin(req, res);
      if (!session) return;

      const loc = await readBody(req);

      if (
        !loc.name ||
        !loc.state ||
        !Number.isFinite(Number(loc.lat)) ||
        !Number.isFinite(Number(loc.lon))
      ) {
        return send(res, 400, {
          success: false,
          message: 'Valid city, state, latitude and longitude are required.'
        });
      }

      const [result] = await db.execute(
        `INSERT INTO locations
         (city_name, state_name, country, latitude, longitude, category, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          loc.name.trim(),
          loc.state.trim(),
          loc.country || 'India',
          Number(loc.lat),
          Number(loc.lon),
          loc.category || null,
          loc.notes || null
        ]
      );

      const [rows] = await db.execute(
        locationSelect() + ' WHERE location_id = ?',
        [result.insertId]
      );

      return send(res, 201, rows[0]);
    }

    const locationMatch = pathname.match(/^\/api\/locations\/(\d+)$/);

    if (locationMatch && method === 'PUT') {
      const session = requireAdmin(req, res);
      if (!session) return;

      const id = locationMatch[1];
      const data = await readBody(req);

      const allowed = {
        name: 'city_name',
        state: 'state_name',
        country: 'country',
        lat: 'latitude',
        lon: 'longitude',
        category: 'category',
        notes: 'notes'
      };

      const updates = [];
      const values = [];

      for (const [key, column] of Object.entries(allowed)) {
        if (data[key] !== undefined) {
          if (['lat', 'lon'].includes(key) &&
              !Number.isFinite(Number(data[key]))) {
            return send(res, 400, {
              success: false,
              message: `Invalid ${key} value.`
            });
          }

          updates.push(`${column} = ?`);
          values.push(
            ['lat', 'lon'].includes(key)
              ? Number(data[key])
              : data[key]
          );
        }
      }

      if (!updates.length) {
        return send(res, 400, {
          success: false,
          message: 'No valid fields to update.'
        });
      }

      values.push(id);

      const [result] = await db.execute(
        `UPDATE locations SET ${updates.join(', ')}
         WHERE location_id = ? AND is_active = 1`,
        values
      );

      if (!result.affectedRows) {
        return send(res, 404, {
          success: false,
          message: 'Location not found.'
        });
      }

      const [rows] = await db.execute(
        locationSelect() + ' WHERE location_id = ?',
        [id]
      );

      return send(res, 200, rows[0]);
    }

    if (locationMatch && method === 'DELETE') {
      const session = requireAdmin(req, res);
      if (!session) return;

      const id = locationMatch[1];

      const [result] = await db.execute(
        `UPDATE locations SET is_active = 0
         WHERE location_id = ? AND is_active = 1`,
        [id]
      );

      if (!result.affectedRows) {
        return send(res, 404, {
          success: false,
          message: 'Location not found.'
        });
      }

      return send(res, 200, {
        success: true,
        deletedId: id
      });
    }

    // -------------------- FAVOURITES --------------------

    if (pathname === '/api/favorites' && method === 'GET') {
      const session = requireLogin(req, res);
      if (!session) return;

      const [favorites] = await db.execute(
        `SELECT l.location_id AS id,
                l.city_name AS name,
                l.state_name AS state,
                l.latitude AS lat,
                l.longitude AS lon,
                l.category,
                l.notes
         FROM favorites f
         JOIN locations l ON f.location_id = l.location_id
         WHERE f.user_id = ? AND l.is_active = 1`,
        [session.userId]
      );

      return send(res, 200, {
        success: true,
        favorites
      });
    }

    if (pathname === '/api/favorites' && method === 'POST') {
      const session = requireLogin(req, res);
      if (!session) return;

      const { locationId } = await readBody(req);

      if (!Number.isInteger(Number(locationId))) {
        return send(res, 400, {
          success: false,
          message: 'A valid location ID is required.'
        });
      }

      const [locations] = await db.execute(
        'SELECT location_id FROM locations WHERE location_id = ? AND is_active = 1',
        [locationId]
      );

      if (!locations.length) {
        return send(res, 404, {
          success: false,
          message: 'Location not found.'
        });
      }

      await db.execute(
        `INSERT INTO favorites (user_id, location_id)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE user_id = VALUES(user_id)`,
        [session.userId, locationId]
      );

      return send(res, 201, {
        success: true,
        message: 'Favorite saved successfully.'
      });
    }

    const favoriteMatch = pathname.match(/^\/api\/favorites\/(\d+)$/);

    if (favoriteMatch && method === 'DELETE') {
      const session = requireLogin(req, res);
      if (!session) return;

      const locationId = favoriteMatch[1];

      const [result] = await db.execute(
        'DELETE FROM favorites WHERE user_id = ? AND location_id = ?',
        [session.userId, locationId]
      );

      return send(res, 200, {
        success: true,
        message: result.affectedRows
          ? 'Favorite removed successfully.'
          : 'Favorite was not found.'
      });
    }

    // -------------------- CITIZEN REPORTS --------------------

    if (pathname === '/api/reports' && method === 'POST') {
      const session = requireLogin(req, res);
      if (!session) return;

      const { locationId, eventType, severity, description } =
        await readBody(req);

      const allowedSeverity = [
        'Low',
        'Moderate',
        'High',
        'Emergency'
      ];

      if (
        !locationId ||
        !eventType ||
        !allowedSeverity.includes(severity) ||
        typeof description !== 'string' ||
        description.trim().length < 15 ||
        description.trim().length > 300
      ) {
        return send(res, 400, {
          success: false,
          message: 'Please provide a valid location, event type, severity and description.'
        });
      }

      const [locations] = await db.execute(
        `SELECT location_id FROM locations
         WHERE location_id = ? AND is_active = 1`,
        [locationId]
      );

      if (!locations.length) {
        return send(res, 400, {
          success: false,
          message: 'Select an existing active location.'
        });
      }

      const [result] = await db.execute(
        `INSERT INTO citizen_reports
         (user_id, location_id, event_type, severity, description)
         VALUES (?, ?, ?, ?, ?)`,
        [
          session.userId,
          locationId,
          eventType,
          severity,
          description.trim()
        ]
      );

      return send(res, 201, {
        success: true,
        message: 'Report submitted successfully.',
        reportId: result.insertId
      });
    }

    if (pathname === '/api/reports' && method === 'GET') {
      const session = requireLogin(req, res);
      if (!session) return;

      const isAdmin = session.role === 'ADMIN';

      const [reports] = await db.execute(
        `SELECT
           r.report_id AS id,
           r.event_type AS eventType,
           r.severity,
           r.description,
           r.status,
           r.created_at AS createdAt,
           u.name AS reporterName,
           l.city_name AS city,
           l.state_name AS state
         FROM citizen_reports r
         JOIN users u ON r.user_id = u.user_id
         JOIN locations l ON r.location_id = l.location_id
         ${isAdmin ? '' : 'WHERE r.user_id = ?'}
         ORDER BY r.created_at DESC`,
        isAdmin ? [] : [session.userId]
      );

      return send(res, 200, {
        success: true,
        reports
      });
    }

    const reportMatch = pathname.match(/^\/api\/reports\/(\d+)$/);

    if (reportMatch && method === 'PUT') {
      const session = requireAdmin(req, res);
      if (!session) return;

      const { status } = await readBody(req);
      const allowedStatuses = [
        'Pending',
        'Reviewed',
        'Resolved',
        'Rejected'
      ];

      if (!allowedStatuses.includes(status)) {
        return send(res, 400, {
          success: false,
          message: 'Invalid report status.'
        });
      }

      const [result] = await db.execute(
        'UPDATE citizen_reports SET status = ? WHERE report_id = ?',
        [status, reportMatch[1]]
      );

      if (!result.affectedRows) {
        return send(res, 404, {
          success: false,
          message: 'Report not found.'
        });
      }

      return send(res, 200, {
        success: true,
        message: 'Report status updated.'
      });
    }

    // -------------------- WEATHER RECORDS --------------------

    if (pathname === '/api/weather-records' && method === 'POST') {
      const session = requireLogin(req, res);
      if (!session) return;

      const data = await readBody(req);

      if (!data.locationId) {
        return send(res, 400, {
          success: false,
          message: 'Location ID is required.'
        });
      }

      const [locations] = await db.execute(
        `SELECT location_id FROM locations
         WHERE location_id = ? AND is_active = 1`,
        [data.locationId]
      );

      if (!locations.length) {
        return send(res, 404, {
          success: false,
          message: 'Active location not found.'
        });
      }

      const recordedAt = data.recordedAt
        ? new Date(data.recordedAt)
        : new Date();

      if (Number.isNaN(recordedAt.getTime())) {
        return send(res, 400, {
          success: false,
          message: 'Invalid recording date.'
        });
      }

      // Skip near-duplicate snapshots: at most one record per location per 30 minutes
      const cutoff = new Date(recordedAt.getTime() - 30 * 60 * 1000);
      const [recent] = await db.execute(
        `SELECT record_id FROM weather_records
         WHERE location_id = ? AND recorded_at > ?
         LIMIT 1`,
        [data.locationId, cutoff]
      );

      if (recent.length) {
        return send(res, 200, {
          success: true,
          skipped: true,
          message: 'A recent record already exists for this location.'
        });
      }

      await db.execute(
        `INSERT INTO weather_records
         (location_id, temperature, feels_like, humidity,
          pressure, wind_speed, aqi_value, aqi_scale,
          weather_description, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.locationId,
          data.temperature ?? null,
          data.feelsLike ?? null,
          data.humidity ?? null,
          data.pressure ?? null,
          data.windSpeed ?? null,
          data.aqiValue ?? null,
          data.aqiScale ?? null,
          data.description ?? null,
          recordedAt
        ]
      );

      return send(res, 201, {
        success: true,
        message: 'Weather record saved.'
      });
    }

    if (pathname === '/api/weather-records' && method === 'GET') {
      const session = requireLogin(req, res);
      if (!session) return;

      const locationId = parsedUrl.searchParams.get('locationId');

      let query = `
        SELECT
          wr.record_id AS id,
          wr.location_id AS locationId,
          l.city_name AS city,
          wr.temperature,
          wr.feels_like AS feelsLike,
          wr.humidity,
          wr.pressure,
          wr.wind_speed AS windSpeed,
          wr.aqi_value AS aqiValue,
          wr.aqi_scale AS aqiScale,
          wr.weather_description AS description,
          wr.recorded_at AS recordedAt
        FROM weather_records wr
        JOIN locations l ON wr.location_id = l.location_id
      `;

      const values = [];

      if (locationId) {
        query += ' WHERE wr.location_id = ?';
        values.push(locationId);
      }

      query += ' ORDER BY wr.recorded_at DESC LIMIT 200';

      const [records] = await db.execute(query, values);

      return send(res, 200, {
        success: true,
        records
      });
    }

    // -------------------- SEARCH HISTORY --------------------

    if (pathname === '/api/search-history' && method === 'POST') {
      const session = requireLogin(req, res);
      if (!session) return;

      const { query, locationId } = await readBody(req);

      if (
        typeof query !== 'string' ||
        !query.trim() ||
        query.trim().length > 150
      ) {
        return send(res, 400, {
          success: false,
          message: 'Search query must be between 1 and 150 characters.'
        });
      }

      let validLocationId = null;

      if (locationId !== undefined && locationId !== null) {
        const [locations] = await db.execute(
          `SELECT location_id FROM locations
           WHERE location_id = ? AND is_active = 1`,
          [locationId]
        );

        if (locations.length) {
          validLocationId = locationId;
        }
      }

      await db.execute(
        `INSERT INTO search_history
         (user_id, location_id, search_query)
         VALUES (?, ?, ?)`,
        [session.userId, validLocationId, query.trim()]
      );

      return send(res, 201, {
        success: true,
        message: 'Search recorded.'
      });
    }

    if (pathname === '/api/search-history' && method === 'GET') {
      const session = requireLogin(req, res);
      if (!session) return;

      const [history] = await db.execute(
        `SELECT
           sh.search_id AS id,
           sh.search_query AS query,
           sh.searched_at AS searchedAt,
           sh.location_id AS locationId,
           l.city_name AS city
         FROM search_history sh
         LEFT JOIN locations l ON sh.location_id = l.location_id
         WHERE sh.user_id = ?
         ORDER BY sh.searched_at DESC
         LIMIT 100`,
        [session.userId]
      );

      return send(res, 200, {
        success: true,
        history
      });
    }

    if (pathname === '/api/search-history' && method === 'DELETE') {
      const session = requireLogin(req, res);
      if (!session) return;

      await db.execute(
        'DELETE FROM search_history WHERE user_id = ?',
        [session.userId]
      );

      return send(res, 200, {
        success: true,
        message: 'Search history cleared.'
      });
    }

    // -------------------- STATIC FRONTEND --------------------

    if (pathname.startsWith('/api/')) {
      return send(res, 404, {
        success: false,
        message: 'API endpoint not found.'
      });
    }

    const requestedPath = decodeURIComponent(pathname);
    let filePath = path.resolve(
      DIST_DIR,
      `.${requestedPath === '/' ? '/index.html' : requestedPath}`
    );

    if (!filePath.startsWith(DIST_DIR + path.sep) &&
        filePath !== path.join(DIST_DIR, 'index.html')) {
      return send(res, 403, {
        success: false,
        message: 'Invalid file path.'
      });
    }

    if (
      !fs.existsSync(filePath) ||
      fs.statSync(filePath).isDirectory()
    ) {
      filePath = path.join(DIST_DIR, 'index.html');
    }

    const mimeTypes = {
      '.html': 'text/html',
      '.js': 'application/javascript',
      '.css': 'text/css',
      '.json': 'application/json',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.ico': 'image/x-icon'
    };

    fs.readFile(filePath, (error, content) => {
      if (error) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('File not found.');
        return;
      }

      res.writeHead(200, {
        'Content-Type':
          mimeTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream'
      });

      res.end(content);
    });

  } catch (error) {
    console.error('Server error:', error);

    if (!res.headersSent) {
      send(
        res,
        error.code === 'ER_DUP_ENTRY' ? 409 : 500,
        {
          success: false,
          message: error.code === 'ER_DUP_ENTRY'
            ? 'This record already exists.'
            : 'An unexpected server error occurred.'
        }
      );
    } else {
      res.end();
    }
  }
});

// Remove expired sessions once an hour so the in-memory Map does not grow forever
setInterval(() => {
  const now = Date.now();
  for (const [id, session] of sessions) {
    if (now > session.expiresAt) sessions.delete(id);
  }
}, 60 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`\nDesh Dekho DBMS Server running at http://localhost:${PORT}`);
  console.log('Connected to MySQL database: desh_dekho\n');
});
