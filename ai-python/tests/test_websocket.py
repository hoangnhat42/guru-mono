"""WebSocket endpoint integration tests."""
import pytest


class TestWebSocketEndpoint:
    def test_websocket_ping_pong(self, sync_client):
        with sync_client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "ping"})
            resp = ws.receive_json()
            assert resp == {"type": "pong"}

    def test_websocket_cancel_no_active_stream(self, sync_client):
        with sync_client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "cancel_stream", "session_id": "nonexistent"})
            resp = ws.receive_json()
            assert resp["type"] == "error"
            assert resp["ref"] == "cancel_stream"

    def test_websocket_invalidate_context(self, sync_client):
        with sync_client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "invalidate_context", "container_id": "test-container"})
            resp = ws.receive_json()
            assert resp == {"type": "ack", "ref": "invalidate_context", "container_id": "test-container"}

    def test_websocket_unknown_message_type(self, sync_client):
        with sync_client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "unknown_thing"})
            resp = ws.receive_json()
            assert resp["type"] == "error"
            assert "Unknown message type" in resp["message"]

    def test_websocket_multiple_messages(self, sync_client):
        with sync_client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "ping"})
            assert ws.receive_json()["type"] == "pong"
            ws.send_json({"type": "ping"})
            assert ws.receive_json()["type"] == "pong"
