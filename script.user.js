// ==UserScript==
// @name         IVAC Payment Telegram Notifier (Auto Monitor)
// @namespace    http://tampermonkey.net/
// @version      5.1
// @description  IVAC payment link automatically detect করে Telegram এ notification পাঠায় - DGEPay + SSLCommerz Support
// @author       Md. Oli Ullah
// @match        https://appointment.ivacbd.com/*
// @match        https://payment.ivacbd.com/*
// @match        https://www.ivacbd.com/*
// @match        https://*.ivacbd.com/*
// @match        https://prereg.ivacbd.com/*
// @match        https://checkout.dgepay.net/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=ivacbd.com
// @grant        GM_xmlhttpRequest
// @grant        GM_notification
// @connect      api.telegram.org
// @connect      checkout.dgepay.net
// @connect      dgepay.net
// @run-at       document-start
// ==/UserScript==

(function() {
    'use strict';

    // ==================== TELEGRAM CONFIG ====================
    const TELEGRAM_CONFIG = {
        botToken: '8779274301:AAFS7-lKqnEtJUR8MQu0B0SbJR15o0bypQY',
        chatId: '7806328075',
        userName: 'Md. Oli Ullah'
    };

    // ==================== STATE VARIABLES ====================
    let paymentMonitoringInterval = null;
    let mutationObserver = null;
    let isMonitoring = false;
    let lastFoundPaymentLink = null;
    let checkCount = 0;
    let linksFound = 0;
    let notificationSent = false;
    let interceptedLinks = [];

    let isDragging = false;
    let dragOffsetX = 0;
    let dragOffsetY = 0;

    const PAYMENT_CHECK_INTERVAL = 1500;

    const BLACKLISTED_URLS = [
        'check-payment-status',
        'appointment.ivacbd.com/check',
        '/check/',
        'status'
    ];

    // ==================== PAYMENT URL PATTERNS ====================
    const PAYMENT_URL_PATTERNS = [
        /dgepay\.net/i,
        /checkout\.dgepay\.net/i,
        /sslcommerz\.com/i,
        /securepay\.sslcommerz/i,
        /bkash/i,
        /nagad/i,
        /payment.*gateway/i,
        /gwprocess/i
    ];

    // ==================== 🔥 INTERCEPT window.open() ====================
    const originalWindowOpen = window.open;
    window.open = function(url, ...args) {
        console.log('🔥 [INTERCEPTED] window.open() called with:', url);

        if (url && isPaymentUrl(url)) {
            console.log('💳🎉 PAYMENT LINK CAUGHT via window.open():', url);
            handlePaymentLinkFound(url, 'window.open()');
        }

        return originalWindowOpen.call(this, url, ...args);
    };

    // ==================== 🔥 INTERCEPT window.location ====================
    const originalLocationDescriptor = Object.getOwnPropertyDescriptor(window, 'location') ||
                                        Object.getOwnPropertyDescriptor(Window.prototype, 'location');

    // Monitor location.href changes
    let lastLocationHref = window.location.href;
    setInterval(() => {
        if (window.location.href !== lastLocationHref) {
            const newUrl = window.location.href;
            console.log('🔥 [INTERCEPTED] Location changed to:', newUrl);

            if (isPaymentUrl(newUrl)) {
                console.log('💳🎉 PAYMENT LINK CAUGHT via location change:', newUrl);
                handlePaymentLinkFound(newUrl, 'location.href');
            }
            lastLocationHref = newUrl;
        }
    }, 500);

    // ==================== 🔥 INTERCEPT XMLHttpRequest ====================
    const originalXHROpen = XMLHttpRequest.prototype.open;
    const originalXHRSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function(method, url, ...args) {
        this._interceptedUrl = url;
        this._interceptedMethod = method;
        return originalXHROpen.call(this, method, url, ...args);
    };

    XMLHttpRequest.prototype.send = function(body) {
        this.addEventListener('load', function() {
            try {
                const responseText = this.responseText;
                const requestUrl = this._interceptedUrl;

                // Check if request URL contains payment keywords
                if (requestUrl && (requestUrl.includes('payment') ||
                    requestUrl.includes('pay') ||
                    requestUrl.includes('checkout') ||
                    requestUrl.includes('dgepay') ||
                    requestUrl.includes('initiate'))) {

                    console.log('🔥 [XHR] Payment-related request:', requestUrl);
                    console.log('🔥 [XHR] Response:', responseText.substring(0, 500));

                    // Extract payment URLs from response
                    const foundUrls = extractPaymentUrls(responseText);
                    foundUrls.forEach(url => {
                        console.log('💳🎉 PAYMENT LINK CAUGHT via XHR:', url);
                        handlePaymentLinkFound(url, 'XHR Response');
                    });
                }

                // Also scan ALL responses for payment URLs
                if (responseText && responseText.length < 50000) {
                    const foundUrls = extractPaymentUrls(responseText);
                    foundUrls.forEach(url => {
                        console.log('💳🎉 PAYMENT LINK CAUGHT via XHR scan:', url);
                        handlePaymentLinkFound(url, 'XHR Scan');
                    });
                }

            } catch(e) {
                // Ignore CORS errors
            }
        });

        return originalXHRSend.call(this, body);
    };

    // ==================== 🔥 INTERCEPT Fetch API ====================
    const originalFetch = window.fetch;
    window.fetch = async function(input, init) {
        const url = typeof input === 'string' ? input : (input?.url || '');

        console.log('🔥 [FETCH] Request:', url);

        const response = await originalFetch.call(this, input, init);

        try {
            const clonedResponse = response.clone();
            const text = await clonedResponse.text();

            if (url.includes('payment') || url.includes('pay') ||
                url.includes('checkout') || url.includes('dgepay') ||
                url.includes('initiate')) {

                console.log('🔥 [FETCH] Payment-related response:', text.substring(0, 500));
            }

            // Extract payment URLs from response
            if (text && text.length < 50000) {
                const foundUrls = extractPaymentUrls(text);
                foundUrls.forEach(foundUrl => {
                    console.log('💳🎉 PAYMENT LINK CAUGHT via Fetch:', foundUrl);
                    handlePaymentLinkFound(foundUrl, 'Fetch Response');
                });
            }
        } catch(e) {
            // Ignore errors
        }

        return response;
    };

    // ==================== 🔥 INTERCEPT form.submit() ====================
    const originalFormSubmit = HTMLFormElement.prototype.submit;
    HTMLFormElement.prototype.submit = function() {
        const action = this.action || '';
        console.log('🔥 [FORM] Form submit to:', action);

        if (isPaymentUrl(action)) {
            console.log('💳🎉 PAYMENT LINK CAUGHT via form submit:', action);
            handlePaymentLinkFound(action, 'Form Submit');
        }

        return originalFormSubmit.call(this);
    };

    // ==================== HELPER: Check if URL is payment ====================
    function isPaymentUrl(url) {
        if (!url || typeof url !== 'string') return false;

        const lowerUrl = url.toLowerCase();

        // Check blacklist
        for (let bl of BLACKLISTED_URLS) {
            if (lowerUrl.includes(bl.toLowerCase())) return false;
        }

        // Check payment patterns
        for (let pattern of PAYMENT_URL_PATTERNS) {
            if (pattern.test(url)) return true;
        }

        // Check common payment keywords in URL
        const paymentKeywords = ['checkout', 'payment-methods', 'securepay',
                                  'gateway', 'transaction'];
        return paymentKeywords.some(kw => lowerUrl.includes(kw));
    }

    // ==================== HELPER: Extract payment URLs from text ====================
    function extractPaymentUrls(text) {
        const urls = [];
        if (!text) return urls;

        // Regex to find URLs
        const urlRegex = /https?:\/\/[^\s"'<>\]\)\\]+/gi;
        const matches = text.match(urlRegex) || [];

        for (let match of matches) {
            // Clean up the URL
            let cleanUrl = match.replace(/[",;}\]]+$/, '');

            if (isPaymentUrl(cleanUrl)) {
                // Avoid duplicates
                if (!urls.includes(cleanUrl)) {
                    urls.push(cleanUrl);
                }
            }
        }

        // Also try to parse as JSON and look for URL fields
        try {
            const json = JSON.parse(text);
            const jsonUrls = findUrlsInJson(json);
            jsonUrls.forEach(u => {
                if (isPaymentUrl(u) && !urls.includes(u)) {
                    urls.push(u);
                }
            });
        } catch(e) {
            // Not JSON, that's fine
        }

        return urls;
    }

    // ==================== HELPER: Find URLs in JSON ====================
    function findUrlsInJson(obj) {
        const urls = [];

        if (typeof obj === 'string') {
            if (obj.startsWith('http')) urls.push(obj);
            return urls;
        }

        if (Array.isArray(obj)) {
            obj.forEach(item => urls.push(...findUrlsInJson(item)));
            return urls;
        }

        if (typeof obj === 'object' && obj !== null) {
            // Common field names for payment URLs
            const urlFields = ['url', 'link', 'payment_url', 'paymentUrl',
                             'payment_link', 'paymentLink', 'redirect_url',
                             'redirectUrl', 'redirect', 'gateway_url',
                             'gatewayUrl', 'checkout_url', 'checkoutUrl',
                             'GatewayPageURL', 'gatewayPageUrl',
                             'data', 'payment', 'pay_url'];

            for (let key in obj) {
                if (urlFields.includes(key) && typeof obj[key] === 'string') {
                    if (obj[key].startsWith('http')) {
                        urls.push(obj[key]);
                    }
                }

                // Recursively search
                if (typeof obj[key] === 'object') {
                    urls.push(...findUrlsInJson(obj[key]));
                }
            }
        }

        return urls;
    }

    // ==================== HANDLE FOUND PAYMENT LINK ====================
    function handlePaymentLinkFound(url, source) {
        if (!url || !isPaymentUrl(url)) return;

        // Avoid duplicate notifications
        if (url === lastFoundPaymentLink && notificationSent) {
            console.log('ℹ️ Already notified for this link');
            return;
        }

        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('🎉🎉🎉 PAYMENT LINK FOUND! 🎉🎉🎉');
        console.log('🔗 Link:', url);
        console.log('📡 Source:', source);
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        lastFoundPaymentLink = url;
        linksFound++;

        // Store intercepted link
        interceptedLinks.push({
            url: url,
            source: source,
            time: new Date().toISOString()
        });

        updateStats();
        updateStatus('🎉 Payment Link Found!', '#4CAF50');

        // Wait for DOM to be ready before showing modal
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', () => {
                showPaymentModal(url);
            });
        } else {
            showPaymentModal(url);
        }
    }

    // ==================== WAIT FOR DOM READY ====================
    function onDOMReady(callback) {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', callback);
        } else {
            callback();
        }
    }

    // ==================== TELEGRAM FUNCTION ====================
    async function sendTelegramNotification(paymentLink) {
        const now = new Date();
        const bangladeshTime = now.toLocaleString('bn-BD', {
            timeZone: 'Asia/Dhaka',
            day: '2-digit',
            month: 'long',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: true
        });

        const message = `
🎉 *IVAC Payment Link পাওয়া গেছে!*

👤 *Name:* ${TELEGRAM_CONFIG.userName}
🆔 *Chat ID:* ${TELEGRAM_CONFIG.chatId}

💳 *Payment Link:*
${paymentLink}

⏰ *সময়:* ${bangladeshTime}

🔔 *Status:* Link Active এবং Ready
📱 *Action:* যত তাড়াতাড়ি সম্ভব payment সম্পন্ন করুন!

✅ এই link টা save করে রাখুন

⚡ *Auto notification by:* IVAC Telegram Bot v5.0
        `.trim();

        const telegramUrl = `https://api.telegram.org/bot${TELEGRAM_CONFIG.botToken}/sendMessage`;

        console.log('📤 Telegram notification পাঠাচ্ছি...');
        updateStatus('📤 Telegram এ পাঠাচ্ছি...', '#2196F3');

        try {
            const response = await originalFetch(telegramUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    chat_id: TELEGRAM_CONFIG.chatId,
                    text: message,
                    parse_mode: 'Markdown',
                    disable_web_page_preview: false
                })
            });

            const result = await response.json();

            if (result.ok) {
                console.log('✅ Telegram notification sent!');
                updateStatus('✅ Telegram এ পাঠানো হয়েছে!', '#4CAF50');
                notificationSent = true;

                if (typeof GM_notification !== 'undefined') {
                    GM_notification({
                        title: '✅ Telegram Notification Sent!',
                        text: 'Payment link পাঠানো হয়েছে Telegram এ',
                        timeout: 5000
                    });
                }
                return true;
            } else {
                console.error('❌ Telegram Error:', result.description);
                updateStatus('❌ Telegram Error: ' + result.description, '#f44336');
                return false;
            }
        } catch (error) {
            console.error('❌ Failed to send:', error);
            return await sendWithGM(telegramUrl, message);
        }
    }

    // ==================== FALLBACK GM FUNCTION ====================
    function sendWithGM(telegramUrl, message) {
        return new Promise((resolve) => {
            if (typeof GM_xmlhttpRequest === 'undefined') {
                resolve(false);
                return;
            }

            GM_xmlhttpRequest({
                method: 'POST',
                url: telegramUrl,
                headers: { 'Content-Type': 'application/json' },
                data: JSON.stringify({
                    chat_id: TELEGRAM_CONFIG.chatId,
                    text: message,
                    parse_mode: 'Markdown',
                    disable_web_page_preview: false
                }),
                onload: function(response) {
                    try {
                        const result = JSON.parse(response.responseText);
                        if (result.ok) {
                            console.log('✅ GM: Telegram sent!');
                            updateStatus('✅ Telegram এ পাঠানো হয়েছে!', '#4CAF50');
                            notificationSent = true;
                            resolve(true);
                        } else {
                            resolve(false);
                        }
                    } catch (e) {
                        resolve(false);
                    }
                },
                onerror: () => resolve(false)
            });
        });
    }

    // ==================== CHECK IF ON DGEPAY PAGE ====================
    function checkIfOnPaymentPage() {
        const currentUrl = window.location.href;
        if (isPaymentUrl(currentUrl)) {
            console.log('🎯 Currently ON a payment page:', currentUrl);
            handlePaymentLinkFound(currentUrl, 'Direct Page Load');
        }
    }

    // Check immediately
    checkIfOnPaymentPage();

    // ==================== BUILD UI ON DOM READY ====================
    onDOMReady(function() {

        // Check again on DOM ready
        checkIfOnPaymentPage();

        // ==================== CREATE UI ====================
        const container = document.createElement('div');
        container.style.cssText = `
            position: fixed;
            bottom: 20px;
            right: 20px;
            z-index: 9998;
            cursor: move;
        `;

        const customBox = document.createElement('div');
        customBox.id = 'paymentMonitorBox';
        customBox.style.cssText = `
            width: 340px;
            padding: 20px;
            padding-top: 50px;
            background-color: #ffffff;
            border: 2px solid #00a884;
            border-radius: 15px;
            box-shadow: 0 4px 15px rgba(0, 0, 0, 0.15);
            text-align: center;
            transition: box-shadow 0.3s ease;
            position: relative;
            user-select: none;
        `;

        // ==================== DRAG ====================
        container.addEventListener('mousedown', function(e) {
            if (e.target.tagName === 'BUTTON' || e.target.tagName === 'INPUT' || e.target.tagName === 'A') return;
            isDragging = true;
            container.style.transition = 'none';
            const rect = container.getBoundingClientRect();
            dragOffsetX = e.clientX - rect.left;
            dragOffsetY = e.clientY - rect.top;
            container.style.cursor = 'grabbing';
            customBox.style.boxShadow = '0 8px 25px rgba(0, 0, 0, 0.3)';
            e.preventDefault();
        });

        document.addEventListener('mousemove', function(e) {
            if (!isDragging) return;
            let newX = e.clientX - dragOffsetX;
            let newY = e.clientY - dragOffsetY;
            const maxX = window.innerWidth - container.offsetWidth;
            const maxY = window.innerHeight - container.offsetHeight;
            newX = Math.max(0, Math.min(newX, maxX));
            newY = Math.max(0, Math.min(newY, maxY));
            container.style.left = newX + 'px';
            container.style.top = newY + 'px';
            container.style.right = 'auto';
            container.style.bottom = 'auto';
        });

        document.addEventListener('mouseup', function() {
            if (isDragging) {
                isDragging = false;
                container.style.cursor = 'move';
                customBox.style.boxShadow = '0 4px 15px rgba(0, 0, 0, 0.15)';
            }
        });

        // ==================== MIN/MAX BUTTONS ====================
        const minusButton = document.createElement('button');
        minusButton.innerHTML = '−';
        minusButton.title = 'Minimize';
        minusButton.style.cssText = `
            position: absolute; top: 10px; right: 10px;
            width: 28px; height: 28px; background-color: #f44336;
            color: white; border: none; border-radius: 50%;
            font-size: 18px; font-weight: bold; cursor: pointer;
            box-shadow: 0 2px 5px rgba(0,0,0,0.2); transition: all 0.3s;
            display: flex; align-items: center; justify-content: center;
            line-height: 1; z-index: 10;
        `;
        minusButton.onmouseover = function() { this.style.backgroundColor = '#d32f2f'; this.style.transform = 'scale(1.1)'; };
        minusButton.onmouseout = function() { this.style.backgroundColor = '#f44336'; this.style.transform = 'scale(1)'; };

        const plusButton = document.createElement('button');
        plusButton.innerHTML = '+';
        plusButton.title = 'Expand';
        plusButton.style.cssText = `
            position: absolute; top: 10px; right: 10px;
            width: 28px; height: 28px; background-color: #00a884;
            color: white; border: none; border-radius: 50%;
            font-size: 18px; font-weight: bold; cursor: pointer;
            box-shadow: 0 2px 5px rgba(0,0,0,0.2); transition: all 0.3s;
            display: none; align-items: center; justify-content: center;
            line-height: 1; z-index: 10;
        `;
        plusButton.onmouseover = function() { this.style.backgroundColor = '#008f6f'; this.style.transform = 'scale(1.1)'; };
        plusButton.onmouseout = function() { this.style.backgroundColor = '#00a884'; this.style.transform = 'scale(1)'; };

        // ==================== UI CONTENT ====================
        const title = document.createElement('h3');
        title.innerHTML = '📱 Payment Telegram Monitor v5';
        title.style.cssText = 'margin: 0 0 15px 0; color: #333; font-size: 16px; font-weight: bold;';

        const userBadge = document.createElement('div');
        userBadge.innerHTML = `
            <div style="background: linear-gradient(135deg, #00a884, #008f6f); padding: 10px; border-radius: 8px; color: white; margin-bottom: 15px;">
                <div style="font-size: 13px;">👤 ${TELEGRAM_CONFIG.userName}</div>
                <div style="font-size: 11px; opacity: 0.9;">🆔 ${TELEGRAM_CONFIG.chatId}</div>
            </div>
        `;

        // Interceptor badge (NEW)
        const interceptorBadge = document.createElement('div');
        interceptorBadge.innerHTML = `
            <div style="background: linear-gradient(135deg, #667eea, #764ba2); padding: 8px; border-radius: 8px; color: white; margin-bottom: 15px; font-size: 11px;">
                🔥 Interceptors Active: window.open | XHR | Fetch | Form | iframe
            </div>
        `;

        const statusIndicator = document.createElement('div');
        statusIndicator.id = 'monitoringIndicator';
        statusIndicator.style.cssText = `
            display: flex; align-items: center; justify-content: center;
            gap: 8px; padding: 12px; background: #f5f5f5;
            border-radius: 8px; margin-bottom: 15px;
        `;

        const statusDot = document.createElement('span');
        statusDot.id = 'statusDot';
        statusDot.style.cssText = 'width: 12px; height: 12px; background: #ccc; border-radius: 50%; display: inline-block;';

        const statusText = document.createElement('span');
        statusText.id = 'statusText';
        statusText.innerHTML = '⏸️ Ready';
        statusText.style.cssText = 'font-size: 13px; color: #666; font-weight: 500;';

        statusIndicator.appendChild(statusDot);
        statusIndicator.appendChild(statusText);

        const statsDisplay = document.createElement('div');
        statsDisplay.id = 'statsDisplay';
        statsDisplay.innerHTML = `
            <div style="display: flex; justify-content: space-around; margin-bottom: 15px; font-size: 12px; color: #666;">
                <div>🔍 Checks: <span id="checkCountDisplay">0</span></div>
                <div>✅ Found: <span id="linksFoundDisplay">0</span></div>
                <div>🔥 Caught: <span id="interceptCountDisplay">0</span></div>
            </div>
        `;

        // ==================== BUTTONS ====================
        const buttonContainer = document.createElement('div');
        buttonContainer.style.cssText = 'display: flex; justify-content: center; gap: 10px;';

        const startButton = document.createElement('button');
        startButton.innerHTML = '▶️ Start';
        startButton.style.cssText = `
            padding: 10px 25px; background: linear-gradient(135deg, #4CAF50, #45a049);
            color: white; border: none; border-radius: 8px; font-size: 14px;
            font-weight: bold; cursor: pointer; box-shadow: 0 3px 6px rgba(0,0,0,0.2); transition: all 0.3s;
        `;
        startButton.onmouseover = function() { if (!this.disabled) { this.style.transform = 'translateY(-2px)'; } };
        startButton.onmouseout = function() { this.style.transform = 'translateY(0)'; };

        const stopButton = document.createElement('button');
        stopButton.innerHTML = '⏹️ Stop';
        stopButton.disabled = true;
        stopButton.style.cssText = `
            padding: 10px 25px; background: linear-gradient(135deg, #f44336, #d32f2f);
            color: white; border: none; border-radius: 8px; font-size: 14px;
            font-weight: bold; cursor: pointer; box-shadow: 0 3px 6px rgba(0,0,0,0.2);
            transition: all 0.3s; opacity: 0.6;
        `;
        stopButton.onmouseover = function() { if (!this.disabled) { this.style.transform = 'translateY(-2px)'; } };
        stopButton.onmouseout = function() { this.style.transform = 'translateY(0)'; };

        const testButton = document.createElement('button');
        testButton.innerHTML = '🧪';
        testButton.title = 'Test Telegram';
        testButton.style.cssText = `
            padding: 10px 15px; background: linear-gradient(135deg, #ff9800, #f57c00);
            color: white; border: none; border-radius: 8px; font-size: 14px;
            cursor: pointer; box-shadow: 0 3px 6px rgba(0,0,0,0.2); transition: all 0.3s;
        `;
        testButton.onmouseover = function() { this.style.transform = 'translateY(-2px)'; };
        testButton.onmouseout = function() { this.style.transform = 'translateY(0)'; };

        const boxContent = document.createElement('div');
        boxContent.id = 'monitorBoxContent';

        // ==================== STYLES ====================
        const styleSheet = document.createElement('style');
        styleSheet.textContent = `
            @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
            @keyframes slideUp { from { transform: translateY(50px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
            @keyframes bounce { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-15px); } }
            @keyframes pulse { 0% { box-shadow: 0 0 0 0 rgba(0, 168, 132, 0.7); } 70% { box-shadow: 0 0 0 15px rgba(0, 168, 132, 0); } 100% { box-shadow: 0 0 0 0 rgba(0, 168, 132, 0); } }
            @keyframes blink { 0%, 50% { opacity: 1; } 51%, 100% { opacity: 0.3; } }
            .monitoring-active { animation: blink 1s infinite; }
            .ivac-modal-content {
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                padding: 45px 35px; border-radius: 25px; text-align: center;
                max-width: 500px; box-shadow: 0 25px 70px rgba(0,0,0,0.6);
                animation: slideUp 0.5s ease-out; color: white; position: relative;
            }
            .ivac-modal-icon { font-size: 90px; margin-bottom: 25px; animation: bounce 1.5s infinite; }
            .ivac-modal-title { font-size: 32px; font-weight: bold; margin-bottom: 20px; color: white; text-shadow: 2px 2px 4px rgba(0,0,0,0.3); }
            .ivac-modal-text { font-size: 17px; margin-bottom: 12px; color: rgba(255,255,255,0.95); line-height: 1.6; }
            .telegram-badge { background: rgba(0,168,132,0.4); padding: 15px; border-radius: 12px; margin: 20px 0; border: 2px solid #00a884; backdrop-filter: blur(10px); }
            .ivac-pay-btn { display: inline-block; background: white; color: #667eea; padding: 20px 50px; border-radius: 15px; text-decoration: none; font-weight: bold; font-size: 20px; margin: 25px 0 20px 0; transition: all 0.3s; box-shadow: 0 6px 20px rgba(0,0,0,0.3); }
            .ivac-pay-btn:hover { transform: translateY(-5px); box-shadow: 0 12px 35px rgba(0,0,0,0.4); background: #f0f0f0; }
            .ivac-close-btn { background: rgba(244,67,54,0.8); color: white; border: 2px solid rgba(255,255,255,0.5); padding: 14px 35px; border-radius: 10px; cursor: pointer; font-size: 16px; font-weight: 600; transition: all 0.3s; }
            .ivac-close-btn:hover { background: rgba(244,67,54,1); transform: scale(1.05); }
            .pulse-badge { animation: pulse 2s infinite; }
        `;
        document.head.appendChild(styleSheet);

        // ==================== PAYMENT MODAL ====================
        const paymentModal = document.createElement('div');
        paymentModal.id = 'telegramPaymentModal';
        paymentModal.style.cssText = `
            display: none; position: fixed; top: 0; left: 0;
            width: 100%; height: 100%; background: rgba(0,0,0,0.9);
            z-index: 999999; justify-content: center; align-items: center;
            animation: fadeIn 0.3s ease-in;
        `;

        // ==================== HELPER FUNCTIONS ====================
        window.updateStatus = function(message, color = '#666') {
            statusText.innerHTML = message;
            statusText.style.color = color;
        };

        // Make global
        window.updateStats = function() {
            const checkDisplay = document.getElementById('checkCountDisplay');
            const linksDisplay = document.getElementById('linksFoundDisplay');
            const interceptDisplay = document.getElementById('interceptCountDisplay');
            if (checkDisplay) checkDisplay.textContent = checkCount;
            if (linksDisplay) linksDisplay.textContent = linksFound;
            if (interceptDisplay) interceptDisplay.textContent = interceptedLinks.length;
        };

        // Make showPaymentModal global
        window.showPaymentModal = function(paymentLink) {
            sendTelegramNotification(paymentLink);
            playAlertSound();

            paymentModal.innerHTML = `
                <div class="ivac-modal-content">
                    <div class="ivac-modal-icon">🎉</div>
                    <h2 class="ivac-modal-title">পেমেন্ট লিংক পাওয়া গেছে!</h2>
                    <p class="ivac-modal-text">আপনার IVAC পেমেন্ট লিংক সফলভাবে detect হয়েছে।</p>

                    <div class="telegram-badge pulse-badge">
                        <p style="margin: 0; font-weight: 700; font-size: 18px;">✅ Telegram এ পাঠানো হয়েছে!</p>
                        <p style="margin: 8px 0 0 0; font-size: 15px;">📱 ${TELEGRAM_CONFIG.userName}</p>
                        <p style="margin: 5px 0 0 0; font-size: 13px; opacity: 0.9;">🆔 Chat ID: ${TELEGRAM_CONFIG.chatId}</p>
                    </div>

                    <p class="ivac-modal-text" style="font-size: 14px; word-break: break-all; background: rgba(0,0,0,0.2); padding: 10px; border-radius: 8px;">
                        🔗 ${paymentLink.substring(0, 80)}...
                    </p>

                    <a href="${paymentLink}" target="_blank" class="ivac-pay-btn" id="payNowBtn">
                        💳 এখনই Payment করুন
                    </a>
                    <br>
                    <button class="ivac-close-btn" id="closeModalBtn">❌ বন্ধ করুন</button>
                </div>
            `;

            paymentModal.style.display = 'flex';

            document.getElementById('payNowBtn').onclick = function() {
                window.open(paymentLink, '_blank');
            };
            document.getElementById('closeModalBtn').onclick = function() {
                paymentModal.style.display = 'none';
            };
            paymentModal.onclick = function(e) {
                if (e.target === paymentModal) paymentModal.style.display = 'none';
            };

            if (typeof GM_notification !== 'undefined') {
                GM_notification({
                    title: '🎉 Payment Link Found!',
                    text: 'Click to open payment link',
                    timeout: 10000,
                    onclick: () => window.open(paymentLink, '_blank')
                });
            }
        };

        function setMonitoringState(active) {
            isMonitoring = active;
            if (active) {
                statusDot.style.background = '#4CAF50';
                statusDot.classList.add('monitoring-active');
                startButton.disabled = true;
                startButton.style.opacity = '0.6';
                stopButton.disabled = false;
                stopButton.style.opacity = '1';
                customBox.style.borderColor = '#4CAF50';
            } else {
                statusDot.style.background = '#ccc';
                statusDot.classList.remove('monitoring-active');
                startButton.disabled = false;
                startButton.style.opacity = '1';
                stopButton.disabled = true;
                stopButton.style.opacity = '0.6';
                customBox.style.borderColor = '#00a884';
            }
        }

        // ==================== URL VALIDATION ====================
        function isValidPaymentLink(url) {
            if (!url || typeof url !== 'string') return false;
            const lowerUrl = url.toLowerCase();
            for (let bl of BLACKLISTED_URLS) {
                if (lowerUrl.includes(bl.toLowerCase())) return false;
            }
            if (!url.startsWith('http://') && !url.startsWith('https://')) return false;
            if (url === window.location.href) return false;
            return isPaymentUrl(url);
        }

        // ==================== PAYMENT LINK FINDER (DOM) ====================
        function findPaymentLink() {
            // Check intercepted links first
            if (interceptedLinks.length > 0) {
                const latest = interceptedLinks[interceptedLinks.length - 1];
                if (latest.url && latest.url !== lastFoundPaymentLink) {
                    return latest.url;
                }
            }

            // Priority 1: IVAC Payment Modal
            const ivacPaymentModal = document.getElementById('ivac-payment-modal');
            if (ivacPaymentModal) {
                const isVisible = ivacPaymentModal.classList.contains('show') || ivacPaymentModal.style.display !== 'none';
                if (isVisible) {
                    const selectors = [
                        '#payment-link-btn',
                        '.payment-link',
                        'a[href*="dgepay"]',
                        'a[href*="sslcommerz"]',
                        'a[href*="payment"]',
                        'a[href*="checkout"]'
                    ];
                    for (let sel of selectors) {
                        const link = ivacPaymentModal.querySelector(sel);
                        if (link && link.href && isValidPaymentLink(link.href)) return link.href;
                    }
                }
            }

            // Priority 2: Visible payment modals
            const visibleModals = document.querySelectorAll('.payment-modal.show, .payment-modal[style*="display: block"]');
            for (let modal of visibleModals) {
                const link = modal.querySelector('a.payment-link, a[href*="dgepay"], a[href*="sslcommerz"], a[href*="payment"]');
                if (link && link.href && isValidPaymentLink(link.href)) return link.href;
            }

            // Priority 3: DGEPay links in DOM
            const dgepayLinks = document.querySelectorAll('a[href*="dgepay"], a[href*="checkout.dgepay.net"]');
            for (let link of dgepayLinks) {
                if (link.href && isValidPaymentLink(link.href)) return link.href;
            }

            // Priority 4: SSLCommerz links
            const sslLinks = document.querySelectorAll('a[href*="sslcommerz"], a[href*="securepay"]');
            for (let link of sslLinks) {
                if (link.href && isValidPaymentLink(link.href)) return link.href;
            }

            // Priority 5: Generic selectors
            const genericSels = [
                '#payment-link-btn', 'a[href*="gwprocess"]',
                'a[href*="payment"][target="_blank"]', 'a[href*="checkout"]',
                'a[href*="bkash"]', 'a[href*="nagad"]'
            ];
            for (let sel of genericSels) {
                try {
                    const links = document.querySelectorAll(sel);
                    for (let link of links) {
                        if (link.href && isValidPaymentLink(link.href)) return link.href;
                    }
                } catch(e) {}
            }

            // Priority 6: iframes
            const iframes = document.querySelectorAll('iframe');
            for (let iframe of iframes) {
                if (iframe.src && isPaymentUrl(iframe.src)) return iframe.src;
            }

            // Priority 7: All links text scan
            const allLinks = document.querySelectorAll('a');
            for (let link of allLinks) {
                const text = link.textContent.toLowerCase();
                if ((text.includes('pay') || text.includes('payment') || text.includes('💳')) &&
                    link.href && isValidPaymentLink(link.href)) return link.href;
            }

            return null;
        }

        // ==================== PLAY ALERT SOUND ====================
        function playAlertSound() {
            try {
                const audioContext = new (window.AudioContext || window.webkitAudioContext)();
                const oscillator = audioContext.createOscillator();
                const gainNode = audioContext.createGain();
                oscillator.connect(gainNode);
                gainNode.connect(audioContext.destination);
                oscillator.frequency.value = 800;
                oscillator.type = 'sine';
                gainNode.gain.value = 0.3;
                oscillator.start();
                setTimeout(() => { gainNode.gain.value = 0; }, 200);
                setTimeout(() => { gainNode.gain.value = 0.3; }, 300);
                setTimeout(() => { gainNode.gain.value = 0; }, 500);
                setTimeout(() => { gainNode.gain.value = 0.3; }, 600);
                setTimeout(() => { oscillator.stop(); audioContext.close(); }, 800);
            } catch(e) {}
        }

        // ==================== CHECK PAYMENT (DOM) ====================
        function checkForPayment() {
            checkCount++;
            updateStats();
            updateStatus(`🔍 Checking... (#${checkCount})`, '#2196F3');

            const paymentLink = findPaymentLink();

            if (paymentLink) {
                if (paymentLink !== lastFoundPaymentLink && !notificationSent) {
                    lastFoundPaymentLink = paymentLink;
                    linksFound++;
                    updateStats();
                    updateStatus('🎉 Payment Link Found!', '#4CAF50');
                    showPaymentModal(paymentLink);
                } else if (paymentLink === lastFoundPaymentLink) {
                    updateStatus('✅ Link active', '#4CAF50');
                }
            } else {
                if (lastFoundPaymentLink) {
                    notificationSent = false;
                    lastFoundPaymentLink = null;
                }
                updateStatus(`🔍 Monitoring... (#${checkCount})`, '#666');
            }
        }

        // ==================== MUTATION OBSERVER ====================
        function setupMutationObserver() {
            if (mutationObserver) mutationObserver.disconnect();

            mutationObserver = new MutationObserver((mutations) => {
                for (let mutation of mutations) {
                    if (mutation.addedNodes.length > 0) {
                        for (let node of mutation.addedNodes) {
                            if (node.nodeType === Node.ELEMENT_NODE) {
                                // Check iframes
                                if (node.tagName === 'IFRAME' && node.src && isPaymentUrl(node.src)) {
                                    console.log('🔥 Payment iframe detected:', node.src);
                                    handlePaymentLinkFound(node.src, 'iframe');
                                }

                                if (node.id === 'ivac-payment-modal' ||
                                    node.classList?.contains('payment-modal') ||
                                    node.querySelector?.('#ivac-payment-modal, .payment-modal, .payment-link, a[href*="dgepay"], iframe')) {
                                    setTimeout(() => {
                                        if (isMonitoring && !notificationSent) checkForPayment();
                                    }, 500);
                                }
                            }
                        }
                    }

                    if (mutation.type === 'attributes') {
                        const target = mutation.target;

                        // Check iframe src changes
                        if (target.tagName === 'IFRAME' && target.src && isPaymentUrl(target.src)) {
                            console.log('🔥 iframe src changed to payment URL:', target.src);
                            handlePaymentLinkFound(target.src, 'iframe src change');
                        }

                        if (mutation.attributeName === 'class' &&
                            (target.id === 'ivac-payment-modal' || target.classList?.contains('payment-modal'))) {
                            if (target.classList.contains('show')) {
                                setTimeout(() => {
                                    if (isMonitoring && !notificationSent) checkForPayment();
                                }, 500);
                            }
                        }
                    }
                }
            });

            mutationObserver.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['class', 'style', 'src']
            });
        }

        // ==================== MONITORING FUNCTIONS ====================
        function startMonitoring() {
            if (paymentMonitoringInterval) return;

            console.log('🔍 Payment Monitoring STARTED (v5.0 with Interceptors)');

            notificationSent = false;
            lastFoundPaymentLink = null;

            setMonitoringState(true);
            updateStatus('🔍 Monitoring started...', '#4CAF50');

            setupMutationObserver();
            checkForPayment();

            paymentMonitoringInterval = setInterval(checkForPayment, PAYMENT_CHECK_INTERVAL);
        }

        function stopMonitoring() {
            if (paymentMonitoringInterval) {
                clearInterval(paymentMonitoringInterval);
                paymentMonitoringInterval = null;
            }
            if (mutationObserver) {
                mutationObserver.disconnect();
                mutationObserver = null;
            }
            setMonitoringState(false);
            updateStatus('⏹️ Monitoring stopped', '#666');
        }

        // ==================== TEST TELEGRAM ====================
        async function testTelegram() {
            updateStatus('🧪 Testing...', '#ff9800');

            const testMessage = `
🧪 *টেস্ট মেসেজ*

✅ IVAC Payment Monitor v5.0 সক্রিয়!

👤 *Name:* ${TELEGRAM_CONFIG.userName}
🆔 *Chat ID:* ${TELEGRAM_CONFIG.chatId}
🌐 *Page:* ${window.location.href}

🔥 *Active Interceptors:*
• window.open()
• XMLHttpRequest
• Fetch API
• Form Submit
• iframe Monitor
• Location Monitor

💳 *Gateway:* DGEPay + SSLCommerz

⏰ *Time:* ${new Date().toLocaleString('bn-BD', { timeZone: 'Asia/Dhaka' })}
            `.trim();

            const telegramUrl = `https://api.telegram.org/bot${TELEGRAM_CONFIG.botToken}/sendMessage`;

            try {
                const response = await originalFetch(telegramUrl, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        chat_id: TELEGRAM_CONFIG.chatId,
                        text: testMessage,
                        parse_mode: 'Markdown'
                    })
                });
                const result = await response.json();
                if (result.ok) {
                    updateStatus('✅ Test successful!', '#4CAF50');
                    alert('✅ Telegram টেস্ট সফল!\nTelegram চেক করুন।');
                } else {
                    updateStatus('❌ Test failed', '#f44336');
                    alert('❌ Error: ' + result.description);
                }
            } catch (error) {
                updateStatus('❌ Network Error', '#f44336');
                alert('❌ Network Error!');
            }
        }

        // ==================== ASSEMBLE UI ====================
        buttonContainer.appendChild(startButton);
        buttonContainer.appendChild(stopButton);
        buttonContainer.appendChild(testButton);

        boxContent.appendChild(title);
        boxContent.appendChild(userBadge);
        boxContent.appendChild(interceptorBadge);
        boxContent.appendChild(statusIndicator);
        boxContent.appendChild(statsDisplay);
        boxContent.appendChild(buttonContainer);

        customBox.appendChild(minusButton);
        customBox.appendChild(plusButton);
        customBox.appendChild(boxContent);

        container.appendChild(customBox);
        document.body.appendChild(container);
        document.body.appendChild(paymentModal);

        // ==================== EVENT LISTENERS ====================
        startButton.onclick = startMonitoring;
        stopButton.onclick = stopMonitoring;
        testButton.onclick = testTelegram;

        minusButton.onclick = function(e) {
            e.stopPropagation();
            boxContent.style.display = 'none';
            customBox.style.paddingTop = '10px';
            customBox.style.paddingBottom = '10px';
            customBox.style.width = 'auto';
            minusButton.style.display = 'none';
            plusButton.style.display = 'flex';
        };

        plusButton.onclick = function(e) {
            e.stopPropagation();
            boxContent.style.display = 'block';
            customBox.style.paddingTop = '50px';
            customBox.style.paddingBottom = '20px';
            customBox.style.width = '340px';
            plusButton.style.display = 'none';
            minusButton.style.display = 'flex';
        };

        // ==================== AUTO START ====================
        const autoStartPages = ['appointment.ivacbd.com', 'prereg.ivacbd.com'];
        if (autoStartPages.some(page => window.location.href.includes(page))) {
            setTimeout(startMonitoring, 2000);
        }

        setTimeout(() => {
            const existingModal = document.getElementById('ivac-payment-modal');
            if (existingModal && existingModal.classList.contains('show')) {
                if (!isMonitoring) startMonitoring();
            }
        }, 1000);

        // ==================== CONSOLE INFO ====================
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('📱 IVAC Payment Telegram Notifier v5.0');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('🔥 INTERCEPTORS ACTIVE:');
        console.log('   ✅ window.open() - Hooked');
        console.log('   ✅ XMLHttpRequest - Hooked');
        console.log('   ✅ Fetch API - Hooked');
        console.log('   ✅ Form Submit - Hooked');
        console.log('   ✅ iframe Monitor - Active');
        console.log('   ✅ Location Monitor - Active');
        console.log('');
        console.log('💳 Payment Gateways:');
        console.log('   ✅ DGEPay (checkout.dgepay.net)');
        console.log('   ✅ SSLCommerz (backup)');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    }); // End of onDOMReady

})();
