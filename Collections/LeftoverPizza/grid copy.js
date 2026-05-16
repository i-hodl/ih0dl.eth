const BASE_URL = 'https://api.rarible.org/v0.1/';

let RARIBLE_API_KEY;
let CONTRACT_ADDRESS;

function convertIPFSToHTTP(ipfsUrl) {
    if (ipfsUrl.startsWith("ipfs://ipfs/")) {
        return ipfsUrl.replace("ipfs://ipfs/", "https://ipfs.io/ipfs/");
    } else if (ipfsUrl.startsWith("ipfs://")) {
        return ipfsUrl.replace("ipfs://", "https://ipfs.io/ipfs/");
    } else if (ipfsUrl.startsWith("ipfs/")) {
        return "https://ipfs.io/" + ipfsUrl;
    }
    return ipfsUrl;
}

async function fetchAllItemsInCollection() {
    const url = `${BASE_URL}items/byCollection?collection=ETHEREUM%3A${CONTRACT_ADDRESS}&limit=100`;
    const headers = {
        'Authorization': `Bearer ${RARIBLE_API_KEY}`,
        'Accept': 'application/json',
        'X-API-KEY': RARIBLE_API_KEY
    };

    try {
        const response = await fetch(url, { headers: headers });

        if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();
        return data;
    } catch (error) {
        console.error(`Failed to fetch items for collection: ${CONTRACT_ADDRESS}`, error);
        return null;
    }
}

async function displayNFT(nftData) {
    if (!nftData || !nftData.meta || !nftData.meta.name) {
        console.error(`Incomplete data for item: ${nftData?.id}`, nftData);
        return;
    }

    let image_url;

    if (nftData.meta.originalMetaUri) {
        const metaUri = convertIPFSToHTTP(nftData.meta.originalMetaUri);
        const imageResponse = await fetch(metaUri);
        if (!imageResponse.ok) {
            console.error(`Failed to fetch image data for item: ${nftData.id}`, imageResponse.status);
            return;
        }
        const imageData = await imageResponse.json();
        if (!imageData || !imageData.image) {
            console.error(`Invalid image data for item: ${nftData.id}`);
            return;
        }
        image_url = imageData.image;
    } else if (nftData.meta.content && Array.isArray(nftData.meta.content)) {
        const contentObj = nftData.meta.content.find(content => content['@type'] === "IMAGE");
        if (contentObj && contentObj.url) {
            image_url = contentObj.url;
        } else {
            console.error(`No suitable content found for item: ${nftData.id}`);
            return;
        }
    } else {
        console.error(`No originalMetaUri or suitable content for item: ${nftData.id}`);
        return;
    }

    image_url = convertIPFSToHTTP(image_url);

    const name = nftData.meta.name;
    const div = document.createElement('div');
    div.className = 'nft';

    const imageWrapper = document.createElement('div');
    imageWrapper.className = 'image-wrapper';

    const img = document.createElement('img');
    img.alt = name;
    img.loading = "lazy";
    img.src = "i.gif"; // Placeholder image path
    img.onload = function() {
        img.src = image_url;
        img.classList.add('loaded');
    };

    imageWrapper.appendChild(img);
    div.appendChild(imageWrapper);

    const h2 = document.createElement('h2');
    h2.textContent = name;

    div.appendChild(h2);

    const tokenId = nftData.id.split(':')[2];
    div.addEventListener('click', function() {
        window.location.href = `./single.html?contract_address=${CONTRACT_ADDRESS}&token_id=${tokenId}&image_url=${encodeURIComponent(image_url)}`;
    });

    document.getElementById('nft-grid').appendChild(div);
}

async function displayAllNFTs() {
    const allNFTs = await fetchAllItemsInCollection();
    if (allNFTs && Array.isArray(allNFTs.items)) {
        await Promise.all(allNFTs.items.map(nftData => displayNFT(nftData)));
    }
}

async function fetchConfigurations() {
    try {
        const apiResponse = await fetch('./api.json');
        if (!apiResponse.ok) {
            throw new Error(`Failed to fetch API configuration. Status: ${apiResponse.status}`);
        }
        const apiData = await apiResponse.json();
        RARIBLE_API_KEY = apiData.raribleApiKey;

        const contractResponse = await fetch('./contract.json');
        if (!contractResponse.ok) {
            throw new Error(`Failed to fetch contract configuration. Status: ${contractResponse.status}`);
        }
        const contractData = await contractResponse.json();
        CONTRACT_ADDRESS = contractData.contractAddress;

        displayAllNFTs();
    } catch (error) {
        console.error("Error fetching configurations:", error);
    }
}

fetchConfigurations();
