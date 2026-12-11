(function initCalculator() {
    if (document.getElementById('calc-fab')) return;
    if (!document.body) { setTimeout(initCalculator, 50); return; }

    const fab = document.createElement('button');
    fab.id = 'calc-fab';
    fab.className = 'calc-fab';
    fab.innerHTML = '🧮';
    document.body.appendChild(fab);

    const popup = document.createElement('div');
    popup.id = 'calc-popup';
    popup.className = 'calc-popup hidden';
    popup.innerHTML = `
        <div class="calc-display" id="calc-display">0</div>
        <div class="calc-grid">
            <button class="calc-btn op" data-val="AC">AC</button>
            <button class="calc-btn op" data-val="DEL">DEL</button>
            <button class="calc-btn op" data-val="%">%</button>
            <button class="calc-btn op" data-val="/">÷</button>
            <button class="calc-btn" data-val="7">7</button>
            <button class="calc-btn" data-val="8">8</button>
            <button class="calc-btn" data-val="9">9</button>
            <button class="calc-btn op" data-val="*">×</button>
            <button class="calc-btn" data-val="4">4</button>
            <button class="calc-btn" data-val="5">5</button>
            <button class="calc-btn" data-val="6">6</button>
            <button class="calc-btn op" data-val="-">−</button>
            <button class="calc-btn" data-val="1">1</button>
            <button class="calc-btn" data-val="2">2</button>
            <button class="calc-btn" data-val="3">3</button>
            <button class="calc-btn op" data-val="+">+</button>
            <button class="calc-btn" data-val="0" style="grid-column: span 2;">0</button>
            <button class="calc-btn" data-val=".">.</button>
            <button class="calc-btn equal" data-val="=">=</button>
        </div>
    `;
    document.body.appendChild(popup);

    let isDragging = false;
    let hasMoved = false;
    let startX, startY, initialLeft, initialTop;

    // Modern Pointer Events (Works for Mouse AND Touch)
    fab.addEventListener('pointerdown', (e) => {
        isDragging = true;
        hasMoved = false;
        fab.classList.add('dragging');
        fab.setPointerCapture(e.pointerId); // Locks the mouse to the element

        const rect = fab.getBoundingClientRect();
        initialLeft = rect.left;
        initialTop = rect.top;

        // Switch from right/bottom to left/top for dragging
        fab.style.right = 'auto';
        fab.style.bottom = 'auto';
        fab.style.left = initialLeft + 'px';
        fab.style.top = initialTop + 'px';

        startX = e.clientX;
        startY = e.clientY;
    });

    fab.addEventListener('pointermove', (e) => {
        if (!isDragging) return;
        
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        
        // Only count as a drag if it moves more than 3 pixels
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
            hasMoved = true;
        }

        fab.style.left = `${initialLeft + dx}px`;
        fab.style.top = `${initialTop + dy}px`;
        
        if (hasMoved) popup.classList.add('hidden');
    });

    fab.addEventListener('pointerup', (e) => {
        if (!isDragging) return;
        isDragging = false;
        fab.classList.remove('dragging');
        fab.releasePointerCapture(e.pointerId);

        // Snap to Edge Logic
        const rect = fab.getBoundingClientRect();
        const centerX = rect.left + (rect.width / 2);
        const screenCenter = window.innerWidth / 2;
        
        fab.style.top = 'auto'; // Reset top

        if (centerX < screenCenter) {
            fab.style.left = '24px'; fab.style.right = 'auto';
            popup.style.left = '24px'; popup.style.right = 'auto';
            popup.style.transformOrigin = 'bottom left';
        } else {
            fab.style.left = 'auto'; fab.style.right = '24px';
            popup.style.right = '24px'; popup.style.left = 'auto';
            popup.style.transformOrigin = 'bottom right';
        }

        let bottomPos = window.innerHeight - rect.bottom;
        // Clamp so it doesn't go off-screen, keeping it above the chat button
        bottomPos = Math.max(100, Math.min(bottomPos, window.innerHeight - 100)); 
        
        fab.style.bottom = `${bottomPos}px`;
        popup.style.bottom = `${bottomPos + 76}px`;

        // If it was just a click (not a drag), open the popup
        if (!hasMoved) {
            popup.classList.toggle('hidden');
        }
    });

    // Math Logic
    const display = popup.querySelector('#calc-display');
    let currentString = '';

    popup.addEventListener('click', (e) => {
        const btn = e.target.closest('.calc-btn');
        if (!btn) return;
        const val = btn.dataset.val;

        if (val === 'AC') {
            currentString = ''; display.textContent = '0';
        } else if (val === 'DEL') {
            currentString = currentString.slice(0, -1); display.textContent = currentString || '0';
        } else if (val === '=') {
            try {
                if (!/^[0-9+\-*/().\s%]+$/.test(currentString)) throw new Error('Invalid');
                let evalString = currentString.replace(/%/g, '/100');
                let result = new Function('return ' + evalString)();
                if (!isFinite(result)) throw new Error('Math Error');
                currentString = String(Math.round(result * 100000000) / 100000000);
                display.textContent = currentString;
            } catch (err) {
                display.textContent = 'Error'; currentString = '';
            }
        } else {
            currentString += val; display.textContent = currentString;
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') popup.classList.add('hidden');
    });
})();
