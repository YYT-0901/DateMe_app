package com.dateme.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.util.Base64;
import android.util.Log;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;

@CapacitorPlugin(name = "NativeWebSocket")
public class NativeWebSocketPlugin extends Plugin {
    private static final String TAG = "DateMeWS";
    private static final String WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    private static final String CHANNEL_ID = "dateme_messages";
    private static final String EXTRA_NOTIF_TAP = "dateme_notif_tap";
    private static final String EXTRA_ROUTE = "dateme_notif_route";
    private static final String EXTRA_BOOKING_ID = "dateme_notif_booking_id";
    private static final String EXTRA_INVITATION_ID = "dateme_notif_invitation_id";
    private static final String EXTRA_EVENT = "dateme_notif_event";
    private static final int MAX_MESSAGE_BYTES = 1024 * 1024;
    private static final int CONNECT_TIMEOUT_MS = 10_000;
    private static final int READ_TIMEOUT_MS = 90_000;

    private final AtomicInteger generation = new AtomicInteger(0);
    private final Object writeLock = new Object();
    private final SecureRandom secureRandom = new SecureRandom();
    private final ExecutorService writeExecutor = Executors.newSingleThreadExecutor();

    private volatile Socket activeSocket;
    private volatile OutputStream activeOutput;
    private volatile boolean appInForeground = true;
    private volatile JSObject pendingTap;

    @Override
    public void load() {
        super.load();
        ensureNotificationChannel();
        if (getActivity() != null && getActivity().getIntent() != null) {
            captureTapIntent(getActivity().getIntent(), false);
        }
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        appInForeground = true;
    }

    @Override
    protected void handleOnPause() {
        appInForeground = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        captureTapIntent(intent, true);
    }

    @Override
    protected void handleOnDestroy() {
        closeCurrentSocket(true);
        writeExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void connect(PluginCall call) {
        final String rawUrl = call.getString("url");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing WebSocket url");
            return;
        }
        final URI uri;
        try {
            uri = URI.create(rawUrl.trim());
        } catch (Exception ex) {
            call.reject("Invalid WebSocket url");
            return;
        }
        final String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"ws".equals(scheme) && !"wss".equals(scheme)) {
            call.reject("Unsupported WebSocket scheme");
            return;
        }

        final int connId = generation.incrementAndGet();
        closeCurrentSocket(false);

        Thread readerThread = new Thread(() -> runConnection(connId, uri, "wss".equals(scheme)), "dateme-ws-" + connId);
        readerThread.setDaemon(true);
        readerThread.start();

        JSObject ret = new JSObject();
        ret.put("id", connId);
        call.resolve(ret);
    }

    @PluginMethod
    public void send(PluginCall call) {
        final String data = call.getString("data");
        if (data == null) {
            call.reject("Missing frame payload");
            return;
        }
        final int connId = generation.get();
        writeExecutor.execute(() -> {
            if (generation.get() != connId) return;
            try {
                sendFrame(0x1, data.getBytes(StandardCharsets.UTF_8));
            } catch (IOException ex) {
                Log.w(TAG, "WebSocket send failed: " + ex.getMessage());
                closeIfCurrent(connId);
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        generation.incrementAndGet();
        closeCurrentSocket(true);
        call.resolve();
    }

    @PluginMethod
    public void consumePendingTap(PluginCall call) {
        JSObject tap = pendingTap;
        pendingTap = null;
        JSObject ret = new JSObject();
        if (tap != null) {
            ret.put("tap", tap);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void isFirebaseConfigured(PluginCall call) {
        Context context = getContext();
        boolean configured = false;
        if (context != null) {
            int resId = context.getResources().getIdentifier("google_app_id", "string", context.getPackageName());
            configured = resId != 0 && !context.getString(resId).trim().isEmpty();
        }
        JSObject ret = new JSObject();
        ret.put("configured", configured);
        call.resolve(ret);
    }

    private void runConnection(int connId, URI uri, boolean secure) {
        Socket socket = null;
        String closeReason = "closed";
        try {
            String host = uri.getHost();
            if (host == null || host.isEmpty()) {
                throw new IOException("Missing host");
            }
            int port = uri.getPort();
            if (port <= 0) {
                port = secure ? 443 : 80;
            }
            String path = uri.getRawPath();
            if (path == null || path.isEmpty()) {
                path = "/";
            }
            if (uri.getRawQuery() != null && !uri.getRawQuery().isEmpty()) {
                path = path + "?" + uri.getRawQuery();
            }

            Socket plainSocket = new Socket();
            plainSocket.connect(new InetSocketAddress(host, port), CONNECT_TIMEOUT_MS);
            if (secure) {
                SSLSocketFactory factory = (SSLSocketFactory) SSLSocketFactory.getDefault();
                SSLSocket sslSocket = (SSLSocket) factory.createSocket(plainSocket, host, port, true);
                SSLParameters params = sslSocket.getSSLParameters();
                params.setEndpointIdentificationAlgorithm("HTTPS");
                sslSocket.setSSLParameters(params);
                sslSocket.setSoTimeout(CONNECT_TIMEOUT_MS);
                sslSocket.startHandshake();
                socket = sslSocket;
            } else {
                socket = plainSocket;
            }
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(CONNECT_TIMEOUT_MS);

            if (generation.get() != connId) {
                safeClose(socket);
                return;
            }

            BufferedInputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();

            byte[] nonce = new byte[16];
            secureRandom.nextBytes(nonce);
            String key = Base64.encodeToString(nonce, Base64.NO_WRAP);
            String hostHeader = (port == (secure ? 443 : 80)) ? host : (host + ":" + port);

            String handshake = "GET " + path + " HTTP/1.1\r\n"
                    + "Host: " + hostHeader + "\r\n"
                    + "Upgrade: websocket\r\n"
                    + "Connection: Upgrade\r\n"
                    + "Sec-WebSocket-Key: " + key + "\r\n"
                    + "Sec-WebSocket-Version: 13\r\n"
                    + "\r\n";
            out.write(handshake.getBytes(StandardCharsets.US_ASCII));
            out.flush();

            validateHandshakeResponse(in, key);

            synchronized (writeLock) {
                if (generation.get() != connId) {
                    safeClose(socket);
                    return;
                }
                activeSocket = socket;
                activeOutput = out;
            }

            socket.setSoTimeout(READ_TIMEOUT_MS);
            Log.i(TAG, "WebSocket connected: " + hostHeader);

            JSObject openEvent = new JSObject();
            openEvent.put("id", connId);
            notifyListeners("open", openEvent);

            ByteArrayOutputStream fragmentBuf = new ByteArrayOutputStream();
            int fragmentOpcode = -1;

            while (generation.get() == connId) {
                int b0 = in.read();
                if (b0 < 0) {
                    closeReason = "eof";
                    break;
                }
                int b1 = in.read();
                if (b1 < 0) {
                    closeReason = "eof";
                    break;
                }

                boolean fin = (b0 & 0x80) != 0;
                int opcode = b0 & 0x0F;
                boolean masked = (b1 & 0x80) != 0;
                long length = b1 & 0x7F;

                if (length == 126) {
                    byte[] ext = readExact(in, 2);
                    length = ((ext[0] & 0xFF) << 8) | (ext[1] & 0xFF);
                } else if (length == 127) {
                    byte[] ext = readExact(in, 8);
                    length = 0;
                    for (int i = 0; i < 8; i++) {
                        length = (length << 8) | (ext[i] & 0xFF);
                    }
                }
                if (length < 0 || length > MAX_MESSAGE_BYTES) {
                    closeReason = "frame_too_large";
                    break;
                }

                byte[] maskKey = masked ? readExact(in, 4) : null;
                byte[] payload = readExact(in, (int) length);
                if (maskKey != null) {
                    for (int i = 0; i < payload.length; i++) {
                        payload[i] = (byte) (payload[i] ^ maskKey[i % 4]);
                    }
                }

                if (opcode == 0x8) {
                    closeReason = "server_close";
                    try {
                        sendFrame(0x8, new byte[]{0x03, (byte) 0xE8});
                    } catch (IOException ignored) {
                    }
                    break;
                } else if (opcode == 0x9) {
                    try {
                        sendFrame(0xA, payload);
                    } catch (IOException ex) {
                        closeReason = "pong_failed";
                        break;
                    }
                } else if (opcode == 0xA) {
                    JSObject pong = new JSObject();
                    pong.put("id", connId);
                    notifyListeners("pong", pong);
                } else if (opcode == 0x1 || opcode == 0x2) {
                    fragmentBuf.reset();
                    fragmentBuf.write(payload);
                    if (fin) {
                        if (opcode == 0x1) {
                            dispatchTextMessage(connId, fragmentBuf.toString(StandardCharsets.UTF_8.name()));
                        }
                        fragmentOpcode = -1;
                        fragmentBuf.reset();
                    } else {
                        fragmentOpcode = opcode;
                    }
                } else if (opcode == 0x0 && fragmentOpcode != -1) {
                    if (fragmentBuf.size() + payload.length > MAX_MESSAGE_BYTES) {
                        closeReason = "message_too_large";
                        break;
                    }
                    fragmentBuf.write(payload);
                    if (fin) {
                        if (fragmentOpcode == 0x1) {
                            dispatchTextMessage(connId, fragmentBuf.toString(StandardCharsets.UTF_8.name()));
                        }
                        fragmentOpcode = -1;
                        fragmentBuf.reset();
                    }
                }
            }
        } catch (Exception ex) {
            closeReason = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
            if (generation.get() == connId) {
                Log.w(TAG, "WebSocket ended (" + closeReason + ")");
            }
        } finally {
            synchronized (writeLock) {
                if (activeSocket == socket) {
                    activeSocket = null;
                    activeOutput = null;
                }
            }
            safeClose(socket);
            if (generation.get() == connId) {
                JSObject closed = new JSObject();
                closed.put("id", connId);
                closed.put("reason", closeReason);
                notifyListeners("close", closed);
            }
        }
    }

    private void dispatchTextMessage(int connId, String text) {
        boolean handledByNative = false;
        if (!appInForeground) {
            handledByNative = maybePostNativeNotification(text);
        }
        JSObject event = new JSObject();
        event.put("id", connId);
        event.put("data", text);
        event.put("handledByNative", handledByNative);
        notifyListeners("message", event);
    }

    private boolean maybePostNativeNotification(String rawJson) {
        try {
            JSONObject obj = new JSONObject(rawJson);
            if (!"notification".equals(obj.optString("type")) || !obj.optBoolean("notify", false)) {
                return false;
            }
            Context context = getContext();
            if (context == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return false;
            }

            ensureNotificationChannel();

            String title = obj.optString("title", "DateMe").trim();
            if (title.isEmpty()) title = "DateMe";
            String body = obj.optString("body", "").trim();
            String eventId = obj.optString("id", "");
            String route = obj.optString("route", "messages");
            String bookingId = obj.optString("bookingId", "");
            String invitationId = obj.optString("invitationId", "");
            String eventName = obj.optString("event", "");

            Intent launchIntent = new Intent(context, MainActivity.class);
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            launchIntent.putExtra(EXTRA_NOTIF_TAP, true);
            launchIntent.putExtra(EXTRA_ROUTE, route);
            launchIntent.putExtra(EXTRA_BOOKING_ID, bookingId);
            launchIntent.putExtra(EXTRA_INVITATION_ID, invitationId);
            launchIntent.putExtra(EXTRA_EVENT, eventName);

            int notifId = stableNotificationId(eventId);
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pendingIntent = PendingIntent.getActivity(context, notifId, launchIntent, flags);

            NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                    .setSmallIcon(context.getApplicationInfo().icon)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
                    .setPriority(NotificationCompat.PRIORITY_HIGH)
                    .setDefaults(NotificationCompat.DEFAULT_ALL)
                    .setAutoCancel(true)
                    .setContentIntent(pendingIntent);

            if (eventId != null && !eventId.isEmpty()) {
                NotificationManagerCompat.from(context).notify(eventId, 0, builder.build());
            } else {
                NotificationManagerCompat.from(context).notify(notifId, builder.build());
            }
            return true;
        } catch (Exception ex) {
            Log.w(TAG, "Native background notification failed: " + ex.getMessage());
            return false;
        }
    }

    private void ensureNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        Context context = getContext();
        if (context == null) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "DateMe 消息提醒",
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription("好友请求、预约请求与预约确认等实时通知");
        channel.enableVibration(true);
        manager.createNotificationChannel(channel);
    }

    private void captureTapIntent(Intent intent, boolean notifyNow) {
        if (intent == null || !intent.getBooleanExtra(EXTRA_NOTIF_TAP, false)) {
            return;
        }
        intent.removeExtra(EXTRA_NOTIF_TAP);
        JSObject payload = new JSObject();
        String route = intent.getStringExtra(EXTRA_ROUTE);
        String bookingId = intent.getStringExtra(EXTRA_BOOKING_ID);
        String invitationId = intent.getStringExtra(EXTRA_INVITATION_ID);
        String eventName = intent.getStringExtra(EXTRA_EVENT);
        if (route != null && !route.isEmpty()) payload.put("route", route);
        if (bookingId != null && !bookingId.isEmpty()) payload.put("bookingId", bookingId);
        if (invitationId != null && !invitationId.isEmpty()) payload.put("invitationId", invitationId);
        if (eventName != null && !eventName.isEmpty()) payload.put("event", eventName);

        if (notifyNow) {
            notifyListeners("notificationTap", payload);
        } else {
            pendingTap = payload;
        }
    }

    private static int stableNotificationId(String seed) {
        if (seed == null || seed.isEmpty()) {
            return (int) (System.currentTimeMillis() & 0x7FFFFFFF);
        }
        int hash = seed.hashCode() & 0x7FFFFFFF;
        return hash == 0 ? 1 : hash;
    }

    private void validateHandshakeResponse(InputStream in, String key) throws Exception {
        String statusLine = readHeaderLine(in);
        if (statusLine == null || !statusLine.contains(" 101 ")) {
            throw new IOException("Handshake rejected: " + statusLine);
        }
        String gotAccept = null;
        while (true) {
            String line = readHeaderLine(in);
            if (line == null) {
                throw new EOFException("EOF during handshake");
            }
            if (line.isEmpty()) {
                break;
            }
            int colon = line.indexOf(':');
            if (colon > 0) {
                String name = line.substring(0, colon).trim();
                String value = line.substring(colon + 1).trim();
                if ("Sec-WebSocket-Accept".equalsIgnoreCase(name)) {
                    gotAccept = value;
                }
            }
        }
        MessageDigest sha1 = MessageDigest.getInstance("SHA-1");
        byte[] digest = sha1.digest((key + WS_GUID).getBytes(StandardCharsets.US_ASCII));
        String expectedAccept = Base64.encodeToString(digest, Base64.NO_WRAP);
        if (!expectedAccept.equals(gotAccept)) {
            throw new IOException("Invalid Sec-WebSocket-Accept");
        }
    }

    private static String readHeaderLine(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int prev = -1;
        int cur;
        while ((cur = in.read()) != -1) {
            if (cur == '\n') {
                byte[] bytes = buf.toByteArray();
                int len = bytes.length;
                if (len > 0 && bytes[len - 1] == '\r') {
                    len--;
                }
                return new String(bytes, 0, len, StandardCharsets.US_ASCII);
            }
            buf.write(cur);
            if (buf.size() > 8192) {
                throw new IOException("Handshake header too large");
            }
            prev = cur;
        }
        return prev == -1 ? null : buf.toString(StandardCharsets.US_ASCII.name());
    }

    private static byte[] readExact(InputStream in, int length) throws IOException {
        byte[] data = new byte[length];
        int offset = 0;
        while (offset < length) {
            int read = in.read(data, offset, length - offset);
            if (read < 0) {
                throw new EOFException("Unexpected EOF in WebSocket frame");
            }
            offset += read;
        }
        return data;
    }

    private void sendFrame(int opcode, byte[] payload) throws IOException {
        synchronized (writeLock) {
            OutputStream out = activeOutput;
            if (out == null) {
                throw new IOException("WebSocket not connected");
            }
            int len = payload == null ? 0 : payload.length;
            byte[] mask = new byte[4];
            secureRandom.nextBytes(mask);

            ByteArrayOutputStream frame = new ByteArrayOutputStream(len + 14);
            frame.write(0x80 | (opcode & 0x0F));
            if (len < 126) {
                frame.write(0x80 | len);
            } else if (len <= 65535) {
                frame.write(0x80 | 126);
                frame.write((len >>> 8) & 0xFF);
                frame.write(len & 0xFF);
            } else {
                frame.write(0x80 | 127);
                long l = len;
                for (int i = 7; i >= 0; i--) {
                    frame.write((int) ((l >>> (8 * i)) & 0xFF));
                }
            }
            frame.write(mask);
            if (len > 0) {
                byte[] masked = new byte[len];
                for (int i = 0; i < len; i++) {
                    masked[i] = (byte) (payload[i] ^ mask[i % 4]);
                }
                frame.write(masked);
            }
            out.write(frame.toByteArray());
            out.flush();
        }
    }

    private void closeIfCurrent(int connId) {
        if (generation.get() == connId) {
            closeCurrentSocket(false);
        }
    }

    private void closeCurrentSocket(boolean sendCloseFrame) {
        final Socket socket;
        final OutputStream out;
        synchronized (writeLock) {
            socket = activeSocket;
            out = activeOutput;
            activeSocket = null;
            activeOutput = null;
        }
        if (socket == null) return;
        if (sendCloseFrame && out != null) {
            writeExecutor.execute(() -> {
                try {
                    byte[] mask = new byte[4];
                    secureRandom.nextBytes(mask);
                    byte[] closePayload = new byte[]{0x03, (byte) 0xE8};
                    byte[] frame = new byte[]{
                            (byte) 0x88, (byte) 0x82,
                            mask[0], mask[1], mask[2], mask[3],
                            (byte) (closePayload[0] ^ mask[0]),
                            (byte) (closePayload[1] ^ mask[1])
                    };
                    out.write(frame);
                    out.flush();
                } catch (IOException ignored) {
                } finally {
                    safeClose(socket);
                }
            });
        } else {
            safeClose(socket);
        }
    }

    private static void safeClose(Socket socket) {
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }
}
