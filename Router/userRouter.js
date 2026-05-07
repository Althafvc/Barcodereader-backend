const express = require('express')
const router = express.Router();
const usercontroller = require('../Controller/userController')
router.post('/tallyfetch',usercontroller.tallyFetch)
module.exports = router