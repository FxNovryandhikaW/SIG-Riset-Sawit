/**
 * Controller: Penyajian Layer Peta GeoJSON (Kabupaten, Prioritas, Sungai & Bendung)
 */

'use strict';

const MapLayerModel = require('../models/mapLayerModel.js');
const { sendJson } = require('../config/http.js');

async function getKabupaten(_req, res) {
  const geojson = await MapLayerModel.getKabupatenGeoJson();
  return sendJson(res, 200, geojson);
}

async function getPrioritas(_req, res) {
  const geojson = await MapLayerModel.getPrioritasGeoJson();
  return sendJson(res, 200, geojson);
}

async function getSungai(_req, res) {
  const geojson = await MapLayerModel.getSungaiGeoJson();
  return sendJson(res, 200, geojson);
}

async function getBendung(_req, res) {
  const geojson = await MapLayerModel.getBendungGeoJson();
  return sendJson(res, 200, geojson);
}

module.exports = {
  getKabupaten,
  getPrioritas,
  getSungai,
  getBendung,
};
