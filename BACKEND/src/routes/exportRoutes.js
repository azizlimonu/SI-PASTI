const express = require('express');
const router = express.Router();
const { exportExcel } = require('../controllers/exportController');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

router.get('/excel', exportExcel);

module.exports = router;