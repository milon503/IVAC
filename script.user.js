// ==UserScript==
// @name         DGEPay Auto Click - Continue Payment
// @namespace    http://tampermonkey.net/
// @version      2.0
// @description  DGEPay page এ "Continue Payment" button এ auto click করে
// @author       Md. Oli Ullah
// @match        https://checkout.dgepay.net/*
// @match        https://*.dgepay.net/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=dgepay.net
// @grant        GM_notification
// @run-at       document-end
// ==/UserScript==

(function() {
    'use strict';

    console.log('🚀 DGEPay Auto Click v2.0 Started!');

    let clicked = false;
    let attempts = 0;
    const maxAttempts = 120;

    // ==================== FIND & CLICK ====================
    function findAndClick() {
        if (clicked) return true;

        // Method 1: Orange button with "Continue Payment" text
        const buttons = document.querySelectorAll('button');
        for (let btn of buttons) {
            const text = btn.textContent.toLowerCase();
            const hasContinue = text.includes('continue');
            const hasPayment = text.includes('payment');
            const isOrange = btn.className.includes('FF671F') ||
                            btn.style.backgroundColor.includes('255, 103, 31') ||
                            getComputedStyle(btn).backgroundColor.includes('255, 103, 31');

            if ((hasContinue && hasPayment) || (isOrange && hasPayment)) {
                console.log('🎯 Found Continue Payment button!');
                return clickButton(btn);
            }
        }

        // Method 2: Find by pt-4 parent div
        const pt4Div = document.querySelector('div.pt-4 button');
        if (pt4Div) {
            const text = pt4Div.textContent.toLowerCase();
            if (text.includes('continue') || text.includes('payment')) {
                console.log('🎯 Found button inside pt-4 div!');
                return clickButton(pt4Div);
            }
        }

        // Method 3: Find by rounded-full class with orange bg
        const roundedBtns = document.querySelectorAll('button.rounded-full');
        for (let btn of roundedBtns) {
            if (btn.className.includes('FF671F')) {
                console.log('🎯 Found rounded-full orange button!');
                return clickButton(btn);
            }
        }

        // Method 4: Find button with arrow-right icon (but NOT the red DGePay button)
        const arrowBtns = document.querySelectorAll('button .lucide-arrow-right');
        for (let arrow of arrowBtns) {
            const btn = arrow.closest('button');
            if (btn && !btn.className.includes('E30D18') && !btn.textContent.includes('DGePay')) {
                console.log('🎯 Found button with arrow (not DGePay)!');
                return clickButton(btn);
            }
        }

        // Method 5: Find by h-14 class (Continue Payment is h-14, DGePay is h-41.5)
        const h14Btns = document.querySelectorAll('button.h-14');
        for (let btn of h14Btns) {
            console.log('🎯 Found h-14 button!');
            return clickButton(btn);
        }

        // Method 6: Direct text search in spans
        const spans = document.querySelectorAll('button span');
        for (let span of spans) {
            if (span.textContent.trim() === 'Continue Payment') {
                const btn = span.closest('button');
                if (btn) {
                    console.log('🎯 Found exact "Continue Payment" span!');
                    return clickButton(btn);
                }
            }
        }

        return false;
    }

    // ==================== CLICK BUTTON ====================
    function clickButton(btn) {
        if (clicked) return true;
        if (btn.disabled) {
            console.log('⚠️ Button disabled, waiting...');
            return false;
        }

        // Wait 500ms then click
        setTimeout(() => {
            if (clicked) return;

            btn.click();
            clicked = true;

            console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
            console.log('✅ AUTO CLICK SUCCESSFUL!');
            console.log('🎉 "Continue Payment" clicked!');
            console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

            showSuccess();
        }, 500);

        return true;
    }

    // ==================== SUCCESS NOTIFICATION ====================
    function showSuccess() {
        // Browser notification
        if (typeof GM_notification !== 'undefined') {
            GM_notification({
                title: '✅ Auto Click Done!',
                text: 'Continue Payment clicked!',
                timeout: 3000
            });
        }

        // On-page notification
        const div = document.createElement('div');
        div.innerHTML = `
            <div style="
                position: fixed;
                top: 20px;
                left: 50%;
                transform: translateX(-50%);
                background: linear-gradient(135deg, #4CAF50, #45a049);
                color: white;
                padding: 20px 40px;
                border-radius: 15px;
                box-shadow: 0 10px 30px rgba(0,0,0,0.3);
                z-index: 999999;
                font-family: Arial, sans-serif;
                text-align: center;
                animation: popIn 0.5s ease-out;
            ">
                <div style="font-size: 40px; margin-bottom: 10px;">✅</div>
                <div style="font-size: 20px; font-weight: bold;">Auto Click Success!</div>
                <div style="font-size: 14px; margin-top: 5px; opacity: 0.9;">Continue Payment clicked</div>
            </div>
            <style>
                @keyframes popIn {
                    0% { transform: translateX(-50%) scale(0); opacity: 0; }
                    50% { transform: translateX(-50%) scale(1.1); }
                    100% { transform: translateX(-50%) scale(1); opacity: 1; }
                }
            </style>
        `;
        document.body.appendChild(div);

        setTimeout(() => div.remove(), 4000);
    }

    // ==================== RETRY ====================
    function startRetry() {
        const interval = setInterval(() => {
            if (clicked) {
                clearInterval(interval);
                return;
            }

            attempts++;
            console.log(`🔄 Attempt ${attempts}/${maxAttempts}...`);

            if (findAndClick()) {
                clearInterval(interval);
            }

            if (attempts >= maxAttempts) {
                clearInterval(interval);
                console.log('❌ Max attempts reached');
            }
        }, 500);
    }

    // ==================== MUTATION OBSERVER ====================
    const observer = new MutationObserver(() => {
        if (!clicked) findAndClick();
    });

    // ==================== START ====================
    setTimeout(() => {
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
        console.log('🔍 Looking for Continue Payment button...');
        console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

        // Start observer
        if (document.body) {
            observer.observe(document.body, {
                childList: true,
                subtree: true,
                attributes: true
            });
        }

        // Try immediately
        if (!findAndClick()) {
            startRetry();
        }
    }, 1000);

})();
