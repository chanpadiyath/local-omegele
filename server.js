const express = require('express');
const https = require('https');
const fs = require('fs');
const app = express();
const path = require('path');

// SSL Keys
const options = {
  key: fs.readFileSync('key.pem'),
  cert: fs.readFileSync('cert.pem')
};

const server = https.createServer(options, app);
const io = require('socket.io')(server);

app.use(express.static(path.join(__dirname, 'public')));

// GLOBAL STATE
let waitingQueue = [];      
let activePairs = {};       

io.on('connection', (socket) => {
    console.log('User connected:', socket.id);

    // 1. Join / Matchmaking
    socket.on('join', () => {
        // CLEANUP: Ensure user isn't already in queue or chatting
        waitingQueue = waitingQueue.filter(id => id !== socket.id);
        if (activePairs[socket.id]) {
            const oldPartner = activePairs[socket.id];
            delete activePairs[oldPartner];
            delete activePairs[socket.id];
        }

        // MATCHING LOGIC
        if (waitingQueue.length > 0) {
            const partnerId = waitingQueue.shift(); // Get the person waiting longest

            // Register the pair
            activePairs[socket.id] = partnerId;
            activePairs[partnerId] = socket.id;

            console.log(`Matched: ${socket.id} <-> ${partnerId}`);

            // Trigger connection
            socket.emit('initiate', partnerId);
            io.to(partnerId).emit('ready', socket.id);
        } else {
            // No one found, wait in line
            waitingQueue.push(socket.id);
            console.log(`${socket.id} joined waiting line.`);
        }
    });

    // 2. Signaling (Video Handshake)
    socket.on('signal', (data) => {
        io.to(data.target).emit('signal', {
            sender: socket.id,
            signal: data.signal
        });
    });

    // 3. Chat Messages (NEW)
    socket.on('chat_message', (msg) => {
        const partnerId = activePairs[socket.id];
        if (partnerId) {
            io.to(partnerId).emit('chat_message', msg);
        }
    });

    // 4. "Next" Button
    socket.on('next', () => {
        const partnerId = activePairs[socket.id];
        
        // Clean up data
        waitingQueue = waitingQueue.filter(id => id !== socket.id);
        if (partnerId) {
            io.to(partnerId).emit('partner_left'); // Tell partner to reset
            delete activePairs[partnerId];
            delete activePairs[socket.id];
        }
    });

    // 5. Disconnect
    socket.on('disconnect', () => {
        const partnerId = activePairs[socket.id];
        waitingQueue = waitingQueue.filter(id => id !== socket.id);

        if (partnerId) {
            io.to(partnerId).emit('partner_left');
            delete activePairs[partnerId];
            delete activePairs[socket.id];
        }
    });
});

server.listen(3000, '0.0.0.0', () => {
    console.log('SECURE Server running on https://localhost:3000');
});