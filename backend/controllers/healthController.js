/**
 * Controller: Health Check & Metadata Database
 */

'use strict';

const MapLayerModel = require('../models/mapLayerModel.js');
const { sendJson } = require('../config/http.js');

async function getHealth(_req, res) {
  const summary = await MapLayerModel.getHealthSummary();
  return sendJson(res, 200, summary);
}

module.exports = {
  getHealth,
};
