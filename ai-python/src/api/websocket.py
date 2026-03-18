"""WebSocket endpoint for bidirectional real-time communication with backend-go."""
import asyncio
from typing import Any

import structlog
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

logger = structlog.get_logger()
router = APIRouter()

# Active streams that can be cancelled via WebSocket signal
_active_streams: dict[str, asyncio.Task] = {}


def register_stream(session_id: str, task: asyncio.Task) -> None:
    """Register an active stream task for potential cancellation."""
    _active_streams[session_id] = task


def unregister_stream(session_id: str) -> None:
    """Remove a stream task registration."""
    _active_streams.pop(session_id, None)


async def _handle_message(websocket: WebSocket, data: dict[str, Any]) -> None:
    """Route incoming WebSocket messages by type."""
    msg_type = data.get("type")

    if msg_type == "ping":
        await websocket.send_json({"type": "pong"})

    elif msg_type == "cancel_stream":
        session_id = data.get("session_id")
        if session_id and session_id in _active_streams:
            _active_streams[session_id].cancel()
            unregister_stream(session_id)
            await websocket.send_json({"type": "ack", "ref": "cancel_stream", "session_id": session_id})
            logger.info("stream_cancelled", session_id=session_id)
        else:
            await websocket.send_json({"type": "error", "ref": "cancel_stream", "message": "No active stream"})

    elif msg_type == "invalidate_context":
        container_id = data.get("container_id")
        # Context cache invalidation will be implemented in Phase 4
        await websocket.send_json({"type": "ack", "ref": "invalidate_context", "container_id": container_id})
        logger.info("context_invalidated", container_id=container_id)

    else:
        await websocket.send_json({"type": "error", "message": f"Unknown message type: {msg_type}"})


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    """Accept WebSocket connections from backend-go for real-time signals."""
    await websocket.accept()
    client_info = f"{websocket.client.host}:{websocket.client.port}" if websocket.client else "unknown"
    logger.info("websocket_connected", client=client_info)

    try:
        while True:
            data = await websocket.receive_json()
            await _handle_message(websocket, data)
    except WebSocketDisconnect:
        logger.info("websocket_disconnected", client=client_info)
    except Exception as e:
        logger.error("websocket_error", error=str(e), exc_info=True)
