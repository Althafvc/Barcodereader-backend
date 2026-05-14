const express = require("express");
const app = express();
const cors = require("cors");
const dotenv = require("dotenv").config();
const { parseStringPromise } = require("xml2js");
const axios = require("axios");
const port = 7878;
app.use(cors());
app.use(express.json());
const userRouter = require('./Router/userRouter')
app.use('/user',userRouter)

app.listen(port, () => {
    console.log(`🚀 Server is running on http://localhost:${port}`);
});