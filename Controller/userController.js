const axios = require("axios");
const { parseStringPromise } = require("xml2js");
const TALLY_URL = `http://localhost:9000`;
exports.tallyFetch = async (req, res) => {
  const searchPartNumber = String(req.body.partNumber).trim();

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
                            <FETCH>NAME, PARTNUMBER, ALIAS, MAILINGNAME, DESCRIPTION</FETCH>
                        </COLLECTION>
                    </TDLMESSAGE>
                </TDL>
            </DESC>
        </BODY>
    </ENVELOPE>`.trim();

  try {
    const response = await axios.post(TALLY_URL, xmlEnvelope, {
      headers: { "Content-Type": "text/xml" },
      timeout: 30000,
    });

    const result = await parseStringPromise(response.data);
    const items = result?.ENVELOPE?.BODY[0]?.DATA[0]?.COLLECTION[0]?.STOCKITEM;

    if (!items || !Array.isArray(items)) {
      return res
        .status(404)
        .json({ success: false, message: "No items found in Tally" });
    }

    // 1. Find the specific item first
    const foundItem = items.find((item) => {
      let mailingName = "";
      try {
        const mailingList = item["MAILINGNAME.LIST"];
        if (mailingList && mailingList[0] && mailingList[0].MAILINGNAME) {
          const raw = mailingList[0].MAILINGNAME[0];
          mailingName = typeof raw === "object" && raw._ ? raw._ : raw;
        }
      } catch (err) {
        mailingName = "";
      }
      return String(mailingName).trim() === searchPartNumber;
    });

    // 2. If found, parse ITS specific description
    if (foundItem) {
      const name =
        foundItem.$?.NAME ||
        (Array.isArray(foundItem.NAME) ? foundItem.NAME[0] : "N/A");

      // Extract the description string from the found item
      let rawDesc = "";
      try {
        // Tally description can be an array of objects/strings
        const descVal = foundItem.DESCRIPTION[0];
        rawDesc =
          typeof descVal === "object" && descVal._ ? descVal._ : descVal || "";
      } catch (e) {
        rawDesc = "";
      }

      // 1. Improved MRP Match
      const mrpMatch = rawDesc.match(/MRP[^\d]+(\d+)/i);

      // 2. Flexible ERP/XLP Match
      // This looks for ERP/XLP, then the number.
      // The code in parentheses is now OPTIONAL (?) so it won't break the price fetch.
      const xlpMatch = rawDesc.match(
        /(?:XLP|ERP)[^\d]+(\d+)(?:\s*\(([^)]+)\))?/i,
      );

      const mrp = mrpMatch ? mrpMatch[1] : "0";
      const xlp = xlpMatch ? xlpMatch[1] : "0";
      const extraCode = xlpMatch && xlpMatch[2] ? xlpMatch[2] : ""; // Safely check for group 2

      return res.status(200).json({
        success: true,
        message: "Product found",
        product: {
          name: name,
          partNumber: searchPartNumber,
          MRP: mrp,
          XLP: xlp,
          code: extraCode,
        },
      });
    } else {
      return res.status(404).json({
        success: false,
        message: `Product with part number ${searchPartNumber} not found.`,
      });
    }
  } catch (error) {
    console.error("❌ Error:", error.message);
    return res.status(500).json({
      success: false,
      error: error.message,
      message: "Could not retrieve data from Tally. Please check your tally server",
    });
  }
};




















exports.purchaseFetch = async (req, res) => {
  try {
    let { voucherNo } = req.body;
    if (!voucherNo) return res.status(400).json({ success: false, message: "Voucher Number is missing" });

    const cleanVchNo = decodeURIComponent(voucherNo).trim();

    // 1. Fetch Voucher Details from Tally
    const vchXml = `
        <ENVELOPE>
            <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export Data</TALLYREQUEST><TYPE>Collection</TYPE><ID>VchFetch</ID></HEADER>
            <BODY>
                <DESC>
                    <STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES>
                    <TDL>
                        <TDLMESSAGE>
                            <COLLECTION NAME="VchFetch">
                                <TYPE>Voucher</TYPE>
                                <FILTER>VchNoFilter</FILTER>
                                <FETCH>VoucherNumber, Reference, Date, InventoryEntries.*, AllInventoryEntries.*</FETCH>
                            </COLLECTION>
                            <SYSTEM TYPE="Formula" NAME="VchNoFilter">
                                ($$Upper:$VoucherNumber = $$Upper:"${cleanVchNo}") OR ($$Upper:$Reference = $$Upper:"${cleanVchNo}")
                            </SYSTEM>
                        </TDLMESSAGE>
                    </TDL>
                </DESC>
            </BODY>
        </ENVELOPE>`;

    const vchResponse = await axios.post(TALLY_URL, vchXml, { headers: { "Content-Type": "text/xml" } });
    const vchResult = await parseStringPromise(vchResponse.data);
    const voucher = vchResult?.ENVELOPE?.BODY?.[0]?.DATA?.[0]?.COLLECTION?.[0]?.VOUCHER?.[0];

    if (!voucher) return res.status(404).json({ success: false, message: "Voucher not found" });

    const inventoryData = voucher["INVENTORYENTRIES.LIST"] || voucher["ALLINVENTORYENTRIES.LIST"] || [];
    const itemsArray = Array.isArray(inventoryData) ? inventoryData : [inventoryData];

    // 2. Fetch Stock Master Details for MRP/ERP and Actual Part Numbers
    const stockXml = `
        <ENVELOPE>
            <HEADER><VERSION>1</VERSION><TALLYREQUEST>Export Data</TALLYREQUEST><TYPE>Collection</TYPE><ID>StockDetails</ID></HEADER>
            <BODY>
                <DESC>
                    <STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES>
                    <TDL><TDLMESSAGE>
                        <COLLECTION NAME="StockDetails">
                            <TYPE>StockItem</TYPE>
                            <FETCH>NAME, MAILINGNAME, DESCRIPTION, PARTNUMBER, MAILINGNAME.LIST.*</FETCH>
                        </COLLECTION>
                    </TDLMESSAGE></TDL>
                </DESC>
            </BODY>
        </ENVELOPE>`;

    const stockResponse = await axios.post(TALLY_URL, stockXml, { headers: { "Content-Type": "text/xml" } });
    const stockResult = await parseStringPromise(stockResponse.data);
    const allMasterItems = stockResult?.ENVELOPE?.BODY?.[0]?.DATA?.[0]?.COLLECTION?.[0]?.STOCKITEM || [];

    // 3. Map and Merge Data
    const formattedItems = itemsArray.map((vchItem) => {
      const itemName = (vchItem.STOCKITEMNAME?.[0] || "").trim();
      const vchPartNo = (vchItem.PARTNUMBER?.[0] || "").trim();

      const masterItem = allMasterItems.find((m) => {
        const getVal = (item, fieldName) => {
          if (item.$ && item.$[fieldName]) return item.$[fieldName].trim().toLowerCase();
          const val = item[fieldName];
          if (!val) return "";
          const target = Array.isArray(val) ? val[0] : val;
          if (typeof target === "object") return (target._ || target.NAME || "").trim().toLowerCase();
          return target.toString().trim().toLowerCase();
        };

        const mPrimary = getVal(m, 'NAME');
        const mPart = getVal(m, 'PARTNUMBER');
        
        let mMailing = "";
        try {
          if (m["MAILINGNAME.LIST"]?.[0]?.MAILINGNAME) {
            const rawMailing = m["MAILINGNAME.LIST"][0].MAILINGNAME[0];
            mMailing = (typeof rawMailing === 'object' ? rawMailing._ : rawMailing || "").trim().toLowerCase();
          }
        } catch (e) {}

        const targetName = itemName.toLowerCase();
        const targetPart = vchPartNo.toLowerCase();

        return (mPrimary === targetName || mMailing === targetName || (mPart !== "" && mPart === targetPart));
      });

      let rawDesc = "";
      let masterPartNumber = "";
      let masterName = '';

      if (masterItem) {
        // EXTRACTION: Using the actual part number from Mailing Name as requested
        masterPartNumber = masterItem?.['MAILINGNAME.LIST']?.[0]?.['MAILINGNAME']?.[0]?._ || "";
      
        const descSource = masterItem.DESCRIPTION || [];
        const descLines = Array.isArray(descSource) ? descSource : [descSource];
        rawDesc = descLines.map(line => (typeof line === "object" ? line._ : line || "")).join(" ");
      }

      // Regex for MRP and ERP (XLP)
      const mrpMatch = rawDesc.match(/MRP\s*[:]\s*([\d.]+)/i);
      const xlpMatch = rawDesc.match(/(?:XLP|ERP)\s*[:]\s*([\d.]+)(?:\s*\(([^)]+)\))?/i);

      const mrpVal = mrpMatch ? mrpMatch[1] : "0";
      const erpVal = xlpMatch ? xlpMatch[1] : "0";

      return {
        name: itemName,
        billedQty: parseFloat(vchItem.BILLEDQTY?.[0]?.replace(/[^0-9.]/g, "")) || 0,
        // Send the specific masterPartNumber to the frontend
        // Fallback sequence: Master Part > Voucher Part > Item Name
        partNumber: masterPartNumber.trim() || vchPartNo || itemName,
        mrp: mrpVal,
        erp: erpVal,
        code: xlpMatch && xlpMatch[2] ? xlpMatch[2] : "",
      };
    });

    return res.status(200).json({
      success: true,
      voucherNo: voucher.VOUCHERNUMBER?.[0] || voucher.REFERENCE?.[0],
      items: formattedItems,
    });

  } catch (error) {
    console.error("Purchase Fetch Error:", error);
    return res.status(500).json({ success: false, message: "Could not retrieve data from Tally"});
  }
};