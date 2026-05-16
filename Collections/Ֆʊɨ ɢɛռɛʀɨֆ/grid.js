let RARIBLE_API_KEY;
let CONTRACT_ADDRESS;
let NUM_TOKENS;

async function fetchNFTMetadata(itemId) {
    try {
        const response = await fetch(`https://api.rarible.org/v0.1/items/${itemId}`, {
            headers: {
                'Authorization': `Bearer ${RARIBLE_API_KEY}`,
                'Accept': 'application/json',
                'X-API-KEY': RARIBLE_API_KEY
            },
        });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        return await response.json();
    } catch (error) {
        console.log(`Failed to fetch data for item: ${itemId}`, error);
        return null;
    }
}

async function displayNFT(itemId) {
    const nftData = await fetchNFTMetadata(itemId);
  
    if (!nftData || !nftData.meta || !nftData.meta.name) {
        console.error(`Incomplete data for item: ${itemId}`, nftData);
        return;
    }

    let image_url;

    if (nftData.meta.originalMetaUri) {
        // existing code ...
        // Convert originalMetaUri to an accessible URL if it starts with ipfs://
        let metaUri = nftData.meta.originalMetaUri;
        if (metaUri.startsWith("ipfs://")) {
            metaUri = metaUri.replace("ipfs://", "https://ipfs.io/ipfs/");
        }
        
        const imageResponse = await fetch(metaUri);
        if (!imageResponse.ok) {
            console.error(`Failed to fetch image data for item: ${itemId}`, imageResponse.status);
            return;
        }
        const imageData = await imageResponse.json();
        image_url = imageData.image;
    } else if (nftData.meta.content && nftData.meta.content.length > 0) {
        const contentObj = nftData.meta.content.find(content => content['@type'] === "IMAGE"); // Search for the IMAGE type
        if (contentObj && contentObj.url) {
            image_url = contentObj.url;
        } else {
            console.error(`No suitable content found for item: ${itemId}`);
            return;
        }
    } else {
        console.error(`No originalMetaUri or suitable content for item: ${itemId}`);
        return;
    }
  
    if (image_url.startsWith("ipfs://")) {
        image_url = image_url.replace("ipfs://", "https://ipfs.io/ipfs/");
    }
    
    const name = nftData.meta.name;
    const div = document.createElement('div');
    div.className = 'nft';
    const img = document.createElement('img');
    img.src = image_url;
    img.alt = name;
    const h2 = document.createElement('h2');
    h2.textContent = name;
    div.appendChild(img);
    div.appendChild(h2);
  
    const tokenId = itemId.split(':')[2];
    div.addEventListener('click', function() {
        window.location.href = `./single.html?contract_address=${CONTRACT_ADDRESS}&token_id=${tokenId}&image_url=${encodeURIComponent(image_url)}`;
    });    
  
    document.getElementById('nft-grid').appendChild(div);
}

async function displayAllNFTs() {
    for (let i = 1; i <= NUM_TOKENS; i++) {
        await displayNFT(`ETHEREUM:${CONTRACT_ADDRESS}:${i}`);
    }
}

async function fetchConfigurations() {
    try {
        const apiResponse = await fetch('./api.json');
        const apiData = await apiResponse.json();
        RARIBLE_API_KEY = apiData.raribleApiKey;

        const contractResponse = await fetch('./contract.json');
        const contractData = await contractResponse.json();
        CONTRACT_ADDRESS = contractData.contractAddress;
        NUM_TOKENS = contractData.numTokens || 10;

        displayAllNFTs();
    } catch (error) {
        console.error("Error fetching configurations:", error);
    }
}

fetchConfigurations();
