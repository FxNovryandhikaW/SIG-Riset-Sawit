/**
 * Router: Pemetaan Seluruh Endpoint REST API /api/* -> Controller MVC
 * Dipakai bersama oleh api/index.js (Vercel Serverless) dan server.js (Server Lokal).
 */

'use strict';

const { sendJson, sendOptions } = require('../config/http.js');
const HealthController = require('../controllers/healthController.js');
const MapLayerController = require('../controllers/mapLayerController.js');
const EmbungController = require('../controllers/embungController.js');
const SpiController = require('../controllers/spiController.js');
const SpatialController = require('../controllers/spatialController.js');

async function handleApiRequest(req, res, urlObj) {
  const pathname = urlObj.pathname;
  const method = req.method;

  if (method === 'OPTIONS') {
    return sendOptions(res);
  }

  try {
    // 1. Health Check
    if (method === 'GET' && pathname === '/api/health') {
      return await HealthController.getHealth(req, res);
    }

    // 2. Layer Peta Dasar & Bendung Eksisting
    if (method === 'GET' && pathname === '/api/kabupaten') {
      return await MapLayerController.getKabupaten(req, res);
    }
    if (method === 'GET' && pathname === '/api/prioritas') {
      return await MapLayerController.getPrioritas(req, res);
    }
    if (method === 'GET' && pathname === '/api/sungai') {
      return await MapLayerController.getSungai(req, res);
    }
    if (method === 'GET' && pathname === '/api/bendung') {
      return await MapLayerController.getBendung(req, res);
    }

    // 3. CRUD Titik Potensial Embung
    if (method === 'GET' && pathname === '/api/embung') {
      return await EmbungController.listEmbung(req, res);
    }
    if (method === 'POST' && pathname === '/api/embung') {
      return await EmbungController.createEmbung(req, res);
    }
    const embMatch = pathname.match(/^\/api\/embung\/(\d+)$/);
    if (embMatch) {
      const id = Number(embMatch[1]);
      if (method === 'PUT') return await EmbungController.updateEmbung(req, res, id);
      if (method === 'DELETE') return await EmbungController.deleteEmbung(req, res, id);
    }

    // 4. Parameter Gamma & Runtun Waktu SPI (CRUD Periode Simulasi)
    if (method === 'GET' && pathname === '/api/gamma') {
      return await SpiController.getGamma(req, res);
    }
    if (method === 'GET' && pathname === '/api/periods') {
      return await SpiController.listPeriods(req, res);
    }
    if (method === 'POST' && pathname === '/api/periods') {
      return await SpiController.createSimulationPeriod(req, res);
    }
    const perMatch = pathname.match(/^\/api\/periods\/([0-9]{4}-[0-9]{2})$/);
    if (perMatch && method === 'DELETE') {
      return await SpiController.deleteSimulationPeriod(req, res, perMatch[1]);
    }

    // 5. Kueri Spasial (Buffer, Point-in-Polygon, Within-Kabupaten)
    if (method === 'GET' && pathname === '/api/spatial/buffer') {
      return await SpatialController.getBuffer(req, res, urlObj);
    }
    if (method === 'GET' && pathname === '/api/spatial/point-in-polygon') {
      return await SpatialController.getPointInPolygon(req, res, urlObj);
    }
    if (method === 'GET' && pathname === '/api/spatial/within-kabupaten') {
      return await SpatialController.getWithinKabupaten(req, res);
    }

    return sendJson(res, 404, { error: `Endpoint API tidak ditemukan: ${method} ${pathname}` });
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) console.error('[MVC API ERROR]', err);
    return sendJson(res, status, {
      error: status >= 500 ? 'Terjadi kesalahan internal server.' : err.message,
      ...(status >= 500 ? { detail: err.message } : {}),
    });
  }
}

module.exports = {
  handleApiRequest,
};
