const { v4: uuidv4 } = require('uuid');
const { Chess } = require('chess.js');

class RoomManager {
    constructor() {
        this.rooms = {};
        this.playerSessions = {}; // Map playerId -> { roomId, color, socketId }
    }

    createRoom(roomId = null) {
        const id = roomId || uuidv4().substring(0, 8);
        this.rooms[id] = {
            id,
            players: {}, // Map playerId -> player object
            gameState: {
                chessEngineState: new Chess().fen(),
                isGameOver: false,
                winner: null,
                farmState: {},
                wheatCounts: {}
            },
            currentTurn: 'white',
            createdAt: Date.now()
        };
        return this.rooms[id];
    }

    getRoom(roomId) {
        return this.rooms[roomId];
    }

    joinRoom(roomId, player, socketId) {
        let room = this.getRoom(roomId);
        if (!room) {
            room = this.createRoom(roomId);
        }

        // Check if player is already in the room (reconnection)
        if (room.players[player.id]) {
            // Update socket ID
            room.players[player.id].socketId = socketId;
            this.playerSessions[player.id] = { roomId, color: room.players[player.id].color, socketId };
            return { room, player: room.players[player.id], isReconnect: true };
        }

        // Check if room is full
        const playerCount = Object.keys(room.players).length;
        if (playerCount >= 2) {
            return { error: 'Room is full' };
        }

        // Assign color
        let color = 'white';
        const existingPlayers = Object.values(room.players);
        if (existingPlayers.length > 0) {
            color = existingPlayers[0].color === 'white' ? 'black' : 'white';
        }

        const newPlayer = {
            id: player.id,
            username: player.username || 'Player',
            color,
            socketId,
            wheatCount: 100,
            farmState: []
        };

        room.players[player.id] = newPlayer;
        this.playerSessions[player.id] = { roomId, color, socketId };

        return { room, player: newPlayer, isReconnect: false };
    }

    handleDisconnect(socketId) {
        // Find player by socketId
        for (const playerId in this.playerSessions) {
            if (this.playerSessions[playerId].socketId === socketId) {
                return this.playerSessions[playerId];
            }
        }
        return null;
    }

    updateGameState(roomId, update) {
        const room = this.getRoom(roomId);
        if (!room) return false;

        if (update.fen) room.gameState.chessEngineState = update.fen;
        if (update.farmState) {
            room.gameState.farmState = { ...room.gameState.farmState, ...update.farmState };
        }
        if (update.wheatCounts) {
            room.gameState.wheatCounts = { ...room.gameState.wheatCounts, ...update.wheatCounts };
        }

        return true;
    }

    // Helper to get opponent socket ID
    getOpponentSocketId(roomId, playerId) {
        const room = this.getRoom(roomId);
        if (!room) return null;

        for (const pid in room.players) {
            if (pid !== playerId) {
                return room.players[pid].socketId;
            }
        }
        return null;
    }
}

module.exports = new RoomManager();
