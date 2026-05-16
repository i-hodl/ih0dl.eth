// Get the modal
var modal = document.getElementById('info-modal');

// Get the button that opens the modal
var btn = document.getElementById('info-btn');

// Get the <span> element that closes the modal
var span = document.getElementsByClassName('close-btn')[0];

// When the user clicks the button, open the modal 
btn.onclick = function() {
    modal.style.display = 'block';
}

// When the user clicks on <span> (x), close the modal
span.onclick = function() {
    modal.style.display = 'none';
}

// When the user clicks anywhere outside of the modal, close it
window.onclick = function(event) {
    if (event.target == modal) {
        modal.style.display = 'none';
    }
}

document.addEventListener('DOMContentLoaded', function() {
    fetch('./objects.json')
    .then(response => response.json())
    .then(data => {
        const container = document.getElementById('items-container');
        const overlay = document.createElement('div');
        overlay.className = 'fullscreen-overlay';
        
        // Create the close button but don't append it yet
        const closeBtn = document.createElement('span');
        closeBtn.innerHTML = '&times;';
        closeBtn.className = 'close-btn';
        closeBtn.style.display = 'none'; // Start hidden

        data.forEach(item => {
            const card = document.createElement('div');
            card.className = 'item-card';

            const media = document.createElement(item.image.endsWith('.mp4') ? 'video' : 'img');
            if (media.tagName === 'VIDEO') {
                media.src = item.image;
                media.loop = true;
                media.muted = true;
                media.setAttribute('playsinline', '');
            } else {
                media.src = item.image;
            }
            media.alt = 'Item Display';
            media.style.cursor = 'pointer';
            card.appendChild(media);

            media.onclick = function() {
                overlay.style.display = 'flex';
                overlay.innerHTML = ''; // Clear previous content
                const cloneMedia = media.cloneNode(true);
                if (cloneMedia.tagName === 'VIDEO') {
                    cloneMedia.autoplay = true;
                    cloneMedia.controls = true; // Add controls in fullscreen
                }
                overlay.appendChild(cloneMedia);
                overlay.appendChild(closeBtn);
                closeBtn.style.display = 'block'; // Show close button
                document.body.appendChild(overlay); // Append overlay if not already
            };

            const name = document.createElement('h3');
            name.textContent = item.name;
            card.appendChild(name);

            //const price = document.createElement('p');
            //price.textContent = `Price: ${item.price}`;
            //card.appendChild(price);

            const link = document.createElement('a');
            link.href = item.url;
            link.textContent = 'View NFT';
            link.target = '_blank';
            card.appendChild(link);

            container.appendChild(card);
        });

        closeBtn.onclick = function() {
            overlay.style.display = 'none';
            closeBtn.style.display = 'none'; // Hide close button again
        };
    })
    .catch(error => console.error('Error loading the JSON data:', error));
});
