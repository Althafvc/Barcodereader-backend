const axios = require("axios");
const { parseStringPromise } = require("xml2js");

// Make sure these are defined at the top of your file or imported
const TALLY_IP = "192.168.1.36";
const TALLY_URL = `http://${TALLY_IP}:9000`;

exports.tallyFetch = async (req, res) => {
    // 1. Get the partNumber from the request body
    const searchPartNumber = String(req.body.partNumber).trim();
    // console.log(`Searching for part number: ${searchPartNumber}`);

     const xmlEnvelope = `

    <ENVELOPE>

        <HEADER>

            <VERSION>1</VERSION>

            <TALLYREQUEST>Export Data</TALLYREQUEST>

            <TYPE>Collection</TYPE>

            <ID>CustomStockItems</ID>

        </HEADER>

        <BODY>

            <DESC>

                <STATICVARIABLES>

                    <SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT>

                </STATICVARIABLES>

                <TDL>

                    <TDLMESSAGE>

                        <COLLECTION NAME="CustomStockItems">

                            <TYPE>StockItem</TYPE>

                            <FETCH>NAME, PARTNUMBER, ALIAS, MAILINGNAME</FETCH>

                        </COLLECTION>

                    </TDLMESSAGE>

                </TDL>

            </DESC>

        </BODY>

    </ENVELOPE>`.trim();// Keep your existing envelope

    try {
        const response = await axios.post(TALLY_URL, xmlEnvelope, {
            headers: { "Content-Type": "text/xml" },
            timeout: 20000,
        });
        
        const result = await parseStringPromise(response.data);
        const items = result?.ENVELOPE?.BODY[0]?.DATA[0]?.COLLECTION[0]?.STOCKITEM;
        
        
        if (!items || !Array.isArray(items)) {
            
            return res.status(404).json({ success: false, message: "No items found in Tally" });
        }

        // 2. Search for the specific item
        // We use .find() because it stops as soon as it finds the match
        const foundItem = items.find((item) => {
            let mailingName = "";
            try {
                const mailingList = item['MAILINGNAME.LIST'];
                if (mailingList && mailingList[0] && mailingList[0].MAILINGNAME) {
                    const raw = mailingList[0].MAILINGNAME[0];
                    mailingName = (typeof raw === 'object' && raw._) ? raw._ : raw;
                    
                }
            } catch (err) { mailingName = ""; }

            // Compare the Tally mailingName with the user's input
            return String(mailingName).trim() === searchPartNumber;
        });

        // 3. If found, format the result. If not, send an error.
        if (foundItem) {
            const name = foundItem.$?.NAME || (Array.isArray(foundItem.NAME) ? foundItem.NAME[0] : "N/A");
            
            return res.status(200).json({ 
                success: true, 
                message: 'Product found', 
                product: {
                    name: name,
                    partNumber: searchPartNumber
                }
            });
        } else {
            return res.status(404).json({ 
                success: false, 
                message: `Product with part number ${searchPartNumber} not found in Tally.` 
            });
        }

    } catch (error) {
        console.error("❌ Error:", error.message);
        return res.status(500).json({ success: false, error: error.message });
    }
};