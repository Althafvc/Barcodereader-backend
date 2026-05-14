const express = require('express')
const router = express.Router();
const usercontroller = require('../Controller/userController')
router.post('/tallyfetch',usercontroller.tallyFetch)
router.post('/purchasefetch', usercontroller.purchaseFetch)
module.exports = router
