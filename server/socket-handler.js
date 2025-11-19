const roomManager = require('./room-manager');

class SocketHandler {
    constructor(io) {
        this.io = io;
    }

    handleConnection(socket) {
        console.log('New client connected:', socket.id);

        socket.on('joinGame', (data) => {
            this.handleJoinGame(socket, data);
        });

        socket.on('chess-move', (data) => {
            this.handleChessMove(socket, data);
        });

        socket.on('farm-update', (data) => {
            this.handleFarmUpdate(socket, data);
        });

        socket.on('game-over', (data) => {
            this.handleGameOver(socket, data);
        });

        socket.on('end-turn', (data) => {
            this.handleEndTurn(socket, data);
        });

        socket.on('disconnect', () => {
            this.handleDisconnect(socket);
        });
    }

    handleJoinGame(socket, data) {
        const { username, roomId, playerId } = data;

        if (!playerId) {
            socket.emit('error', { message: 'Player ID is required' });
            return;
        }

        console.log(`Player ${username} (${playerId}) joining room ${roomId}`);

        const result = roomManager.joinRoom(roomId, { id: playerId, username }, socket.id);

        if (result.error) {
            socket.emit('error', { message: result.error });
            return;
        }

        const { room, player, isReconnect } = result;

        socket.join(room.id);

        // Send initial state
        socket.emit('playerAssigned', {
            roomId: room.id,
            color: player.color,
            isFirstPlayer: Object.keys(room.players).length === 1,
            username: player.username,
            gameState: room.gameState,
            currentTurn: room.currentTurn,
            isReconnect
        });

        // Notify opponent
        socket.to(room.id).emit('opponent-joined', {
            username: player.username,
            isReconnect
        });

        // Check if game can start
        if (Object.keys(room.players).length === 2) {
            this.io.to(room.id).emit('gameStart', {
                roomId: room.id,
                startingTurn: room.currentTurn
            });
        }
    }

    handleChessMove(socket, data) {
        const { roomId, move, fen } = data;
        const room = roomManager.getRoom(roomId);

        if (!room) {
            console.log(`Room ${roomId} not found for chess move`);
            return;
        }

        // Find player by socket ID
        let playerId = null;
        for (const pid in room.players) {
            if (room.players[pid].socketId === socket.id) {
                playerId = pid;
                break;
            }
        }

        if (!playerId) {
            console.log(`Player not found for socket ${socket.id}`);
            socket.emit('error', { message: 'Player not found' });
            return;
        }

        // Validate turn
        const player = room.players[playerId];
        if (!player || player.color !== room.currentTurn) {
            console.log(`Not player's turn. Player color: ${player?.color}, Current turn: ${room.currentTurn}`);
            socket.emit('error', { message: 'Not your turn' });
            return;
        }

        // Update chess state only - DON'T switch turns here
        // Turn switching is handled by handleEndTurn
        room.gameState.chessEngineState = fen;

        console.log(`Chess move processed in room ${roomId}. Move:`, move);

        // Broadcast to other players in the room
        socket.to(roomId).emit('chess-move', { move, fen });
    }

    handleFarmUpdate(socket, data) {
        const { roomId, farmState, wheatCount, playerId } = data;
        const room = roomManager.getRoom(roomId);

        if (!room) return;

        const player = room.players[playerId];
        if (player) {
            player.farmState = farmState;
            player.wheatCount = wheatCount;

            roomManager.updateGameState(roomId, {
                farmState: { [player.color]: farmState },
                wheatCounts: { [player.color]: wheatCount }
            });
        }
    }

    handleEndTurn(socket, data) {
        const { roomId, chessEngineState } = data;
        const room = roomManager.getRoom(roomId);

        if (!room) return;

        // Update chess state if provided
        if (chessEngineState) {
            room.gameState.chessEngineState = chessEngineState;
        }

        // Switch turn
        room.currentTurn = room.currentTurn === 'white' ? 'black' : 'white';
        console.log(`Turn ended in room ${roomId}. New turn: ${room.currentTurn}`);

        // Broadcast new turn to all players in the room
        this.io.to(roomId).emit('turn-change', {
            color: room.currentTurn,
            gameState: room.gameState
        });

        // Also emit 'your-turn' to the specific player whose turn it is
        // This ensures compatibility with client-side listeners
        for (const pid in room.players) {
            const player = room.players[pid];
            if (player.color === room.currentTurn) {
                const socketId = player.socketId;
                if (socketId) {
                    this.io.to(socketId).emit('your-turn', {
                        color: room.currentTurn,
                        phase: 'farming' // Turn always starts with farming phase
                    });
                }
            }
        }
    }

    handleGameOver(socket, data) {
        const { roomId, winner, reason } = data;
        const room = roomManager.getRoom(roomId);
        if (room) {
            room.gameState.isGameOver = true;
            room.gameState.winner = winner;
            this.io.to(roomId).emit('game-over', { winner, reason });
        }
    }

    handleDisconnect(socket) {
        const session = roomManager.handleDisconnect(socket.id);
        if (session) {
            console.log(`Player ${session.color} disconnected from room ${session.roomId}`);
            socket.to(session.roomId).emit('opponent-disconnected', { color: session.color });
        }
    }
}

module.exports = SocketHandler;
