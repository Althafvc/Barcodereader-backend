const express = require("express");
const app = express();
const cors = require("cors");
const dotenv = require("dotenv").config();
const { parseStringPromise } = require("xml2js");
const axios = require("axios");
const TALLY_IP = "192.168.1.36";
const TALLY_URL = `http://${TALLY_IP}:9000`;
const port = 7878;
app.use(cors());
app.use(express.json());

const userRouter = require('./Router/userRouter')
app.use('/user',userRouter)








app.listen(port, () => {
    console.log(`🚀 Server is running on http://localhost:${port}`);
    console.log(`📡 Tally IP configured at: ${TALLY_IP}`);
});



