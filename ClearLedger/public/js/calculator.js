document.addEventListener('DOMContentLoaded', () => {
    // Prevent duplicate rendering if already loaded
    if (document.getElementById('calc-fab')) return;

    // 1. Create Floating Button
    const fab = document.createElement('button');
    fab.id = 'calc-fab';
    fab.className = 'calc-fab';
    fab.innerHTML = '🧮';
    fab.title = 'Calculator';
    document.body.appendChild(fab);

    // 2. Create Calculator Popup
    const popup = document.createElement('div');
    popup.id = 'calc-popup';
    popup.className = 'calc-popup hidden';
    popup.innerHTML = 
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
    ;
    document.body.appendChild(popup);

    // 3. Logic
    const display = popup.querySelector('#calc-display');
    let currentString = '';

    fab.addEventListener('click', () => {
        popup.classList.toggle('hidden');
    });

    popup.addEventListener('click', (e) => {
        const btn = e.target.closest('.calc-btn');
        if (!btn) return;
        const val = btn.dataset.val;

        if (val === 'AC') {
            currentString = '';
            display.textContent = '0';
        } else if (val === 'DEL') {
            currentString = currentString.slice(0, -1);
            display.textContent = currentString || '0';
        } else if (val === '=') {
            try {
                // Safely evaluate math expression
                if (!/^[0-9+\-*/().\s%]+$/.test(currentString)) throw new Error('Invalid');
                // Replace % with /100 for evaluation
                let evalString = currentString.replace(/%/g, '/100');
                let result = new Function('return ' + evalString)();
                if (!isFinite(result)) throw new Error('Math Error');
                
                currentString = String(Math.round(result * 100000000) / 100000000); // fix floating point issues
                display.textContent = currentString;
            } catch (err) {
                display.textContent = 'Error';
                currentString = '';
            }
        } else {
            currentString += val;
            display.textContent = currentString;
        }
    });

    // Close on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') popup.classList.add('hidden');
    });
});