/**
 * Controller: Kueri Spasial (/api/spatial/buffer, /point-in-polygon, /within-kabupaten)
 */

'use strict';

const { sendJson } = require('../config/http.js');
const SpatialModel = require('../models/spatialModel.js');

async function getBuffer(_req, res, urlObj) {
  const lat = Number(urlObj.searchParams.get('lat'));
  const lon = Number(urlObj.searchParams.get('lon'));
  const radiusKm = Math.min(80, Math.max(1, Number(urlObj.searchParams.get('radius_km') || 15)));

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return sendJson(res, 400, { error: 'Parameter lat dan lon wajib berupa angka valid.' });
  }

  const result = await SpatialModel.queryBuffer(lat, lon, radiusKm);
  return sendJson(res, 200, result);
}

async function getPointInPolygon(_req, res, urlObj) {
  const lat = Number(urlObj.searchParams.get('lat'));
  const lon = Number(urlObj.searchParams.get('lon'));

  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return sendJson(res, 400, { error: 'Parameter lat dan lon wajib valid.' });
  }

  const result = await SpatialModel.detectPointInPolygon(lon, lat);
  return sendJson(res, 200, result);
}

async function getWithinKabupaten(_req, res) {
  const result = await SpatialModel.getWithinKabupaten();
  return sendJson(res, 200, result);
}

module.exports = {
  getBuffer,
  getPointInPolygon,
  getWithinKabupaten,
};
