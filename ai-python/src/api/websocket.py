"""WebSocket endpoint for bidirectional real-time communication with backend-go."""
import asyncio
from typing import Any

import logging
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from src.api.routes import _active_streams

logger = logging.getLogger(__name__)
router = APIRouter()


async def _handle_message(websocket: WebSocket, data: dict[str, Any]) -> None:
    """Route incoming WebSocket messages by type."""
    msg_type = data.get("type")

    if msg_type == "ping":
        await websocket.send_json({"type": "pong"})

    elif msg_type == "cancel_stream":
        session_id = data.get("session_id")
        if session_id and session_id in _active_streams:
            _active_streams[session_id].set()
            await websocket.send_json({"type": "ack", "ref": "cancel_stream", "session_id": session_id})
            logger.info(f"[ws] Stream cancelled: {session_id}")
        else:
            await websocket.send_json({"type": "error", "ref": "cancel_stream", "message": "No active stream"})

    elif msg_type == "invalidate_context":
        container_id = data.get("container_id")
        await websocket.send_json({"type": "ack", "ref": "invalidate_context", "container_id": container_id})
        logger.info(f"[ws] Context invalidated: {container_id}")

    else:
        await websocket.send_json({"type": "error", "message": f"Unknown message type: {msg_type}"})


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    """Accept WebSocket connections from backend-go for real-time signals."""
    await websocket.accept()
    client_info = f"{websocket.client.host}:{websocket.client.port}" if websocket.client else "unknown"
    logger.info(f"[ws] Connected: {client_info}")

    try:
        while True:
            data = await websocket.receive_json()
            await _handle_message(websocket, data)
    except WebSocketDisconnect:
        logger.info(f"[ws] Disconnected: {client_info}")
    except Exception as e:
        logger.error(f"[ws] Error: {e}", exc_info=True)
