const os = require('os');
const express = require('express');
const http = require('http');
const path = require('path');
const { WebSocketServer } = require('ws');
const { spawn } = require('child_process');

const PORT = process.env.PORT || 8080;
const app = express();

// Phục vụ giao diện LiveStream Pickleball (index.html) & Trang Trọng Tài (referee.html)
app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Quản lý phòng đồng bộ điểm số Trọng tài <-> Camera Live
// rooms: Map<roomId, { state: object | null, clients: Set<WebSocket> }>
const rooms = new Map();

function getRoom(roomId) {
  const id = String(roomId || 'SAN-1').trim().toUpperCase();
  if (!rooms.has(id)) {
    rooms.set(id, { state: null, clients: new Set() });
  }
  return { id, room: rooms.get(id) };
}

function buildRtmpDestination(url, key) {
  const cleanUrl = url.endsWith('/') ? url : `${url}/`;
  return `${cleanUrl}${key}`;
}

wss.on('connection', (ws) => {
  let ffmpeg = null;
  let joinedRoomId = null;

  const sendLog = (log, level = 'info') => {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ log, level }));
    }
  };

  const stopFfmpeg = () => {
    if (ffmpeg) {
      try {
        ffmpeg.stdin.end();
        ffmpeg.kill('SIGINT');
      } catch (e) {}
      ffmpeg = null;
    }
  };

  const leaveRoom = () => {
    if (joinedRoomId && rooms.has(joinedRoomId)) {
      const r = rooms.get(joinedRoomId);
      r.clients.delete(ws);
      if (r.clients.size === 0 && !r.state) {
        rooms.delete(joinedRoomId);
      }
    }
    joinedRoomId = null;
  };

  ws.on('message', (data, isBinary) => {
    if (!isBinary) {
      try {
        const msg = JSON.parse(data.toString());

        // --- Đồng bộ điểm số Trọng tài ---
        if (msg.type === 'join_room') {
          leaveRoom();
          const { id, room } = getRoom(msg.roomId);
          joinedRoomId = id;
          room.clients.add(ws);
          if (room.state && ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({ type: 'score_sync', roomId: id, state: room.state }));
          }
          return;
        }

        if (msg.type === 'score_update') {
          const { id, room } = getRoom(msg.roomId || joinedRoomId);
          room.state = msg.state;
          for (const client of room.clients) {
            if (client !== ws && client.readyState === ws.OPEN) {
              client.send(JSON.stringify({ type: 'score_sync', roomId: id, state: msg.state }));
            }
          }
          return;
        }

        // --- Điều khiển luồng FFmpeg RTMP ---
        if (msg.type === 'start') {
          stopFfmpeg();
          const { youtube, facebook, fps = 30, bitrate = 2200000, isH264 = false, isAac = false } = msg.config || {};
          const rawOutputs = [];
          const outputs = [];

          if (youtube && youtube.url && youtube.key) {
            const dest = buildRtmpDestination(youtube.url, youtube.key);
            rawOutputs.push(dest);
            outputs.push(`[f=flv:onfail=ignore]${dest}`);
          }
          if (facebook && facebook.url && facebook.key) {
            const dest = buildRtmpDestination(facebook.url, facebook.key);
            rawOutputs.push(dest);
            outputs.push(`[f=flv:onfail=ignore]${dest}`);
          }

          if (rawOutputs.length === 0) {
            sendLog('Chưa có đích phát YouTube hoặc Facebook hợp lệ.', 'error');
            return;
          }

          const gop = fps * 2;
          const videoBitrateK = `${Math.round(bitrate / 1000)}k`;
          const maxrateK = `${Math.round((bitrate * 1.15) / 1000)}k`;
          const bufsizeK = `${Math.round((bitrate * 1.5) / 1000)}k`;

          // Tự nhận diện Render Free (CPU thấp) vs Máy tính cá nhân để chống giật và giảm độ trễ tối đa
          const isLowCpuCloud = Boolean(process.env.RENDER) || (os.cpus().length <= 1);
          const videoArgs = isLowCpuCloud
            ? (isH264
                // Render Free + điện thoại gửi sẵn H.264 -> truyền thẳng (0% CPU video -> KHÔNG GIẬT, độ trễ thấp nhất!)
                ? ['-c:v', 'copy']
                // Render Free (0.1 vCPU) + trình duyệt gửi VP8/VP9 -> nén 360p 20fps siêu nhẹ để hết giật lag
                : [
                    '-vf', 'scale=-2:360',
                    '-c:v', 'libx264',
                    '-preset', 'ultrafast',
                    '-tune', 'zerolatency',
                    '-pix_fmt', 'yuv420p',
                    '-r', '20',
                    '-g', '40',
                    '-keyint_min', '40',
                    '-sc_threshold', '0',
                    '-b:v', '700k',
                    '-maxrate', '800k',
                    '-bufsize', '1000k',
                    '-threads', '1'
                  ])
            : [
                // Máy tính Windows (nhiều nhân CPU) -> nén H.264 Ultrafast Keyframe đúng 2 giây
                '-c:v', 'libx264',
                '-preset', 'ultrafast',
                '-tune', 'zerolatency',
                '-pix_fmt', 'yuv420p',
                '-r', String(fps),
                '-g', String(gop),
                '-keyint_min', String(gop),
                '-sc_threshold', '0',
                '-b:v', videoBitrateK,
                '-maxrate', maxrateK,
                '-bufsize', bufsizeK,
                '-threads', '4'
              ];

          const audioArgs = (isLowCpuCloud && isAac)
            ? ['-c:a', 'copy']
            : [
                '-c:a', 'aac',
                '-b:a', '128k',
                '-ar', '44100',
                '-ac', '2',
                '-af', 'aresample=async=1:min_hard_comp=0.100000:first_pts=0'
              ];

          const args = [
            '-fflags', '+genpts+nobuffer+discardcorrupt',
            '-flags', 'low_delay',
            '-analyzeduration', '100000',
            '-probesize', '100000',
            '-i', 'pipe:0',
            ...videoArgs,
            ...audioArgs,
            '-flush_packets', '1',
            '-muxdelay', '0',
            '-muxpreload', '0',
            '-flvflags', 'no_duration_filesize',
            '-max_muxing_queue_size', '512',
            '-map', '0:v',
            '-map', '0:a?',
            ...(rawOutputs.length === 1
              ? ['-f', 'flv', rawOutputs[0]]
              : ['-flags', '+global_header', '-f', 'tee', outputs.join('|')])
          ];

          const modeLabel = isLowCpuCloud ? (isH264 ? 'Render Siêu Mượt H.264 Passthrough - 0% CPU' : 'Render Siêu Nhẹ 360p Chống Giật') : 'PC H.264 Ultrafast - Keyframe 2s';
          sendLog(`Đang phát tới ${rawOutputs.length} nền tảng (${modeLabel})...`, 'success');
          console.log('[Relay] Spawning ffmpeg ->', rawOutputs.map(u => u.slice(0, 42) + '...').join(', '));
          ffmpeg = spawn('ffmpeg', args);
          ffmpeg._chunksIn = 0;
          ffmpeg._bytesIn = 0;
          let loggedFirstFrame = false;
          let lastStderr = '';

          // Báo trạng thái sau 5 giây nếu chưa thấy khung hình xuất ra (giúp chẩn đoán ngay lập tức)
          const diagTimer = setTimeout(() => {
            if (ffmpeg && !loggedFirstFrame) {
              const kb = Math.round((ffmpeg._bytesIn || 0) / 1024);
              sendLog(`⏳ Đã nhận ${ffmpeg._chunksIn || 0} gói (${kb} KB) từ điện thoại. FFmpeg: ${lastStderr || 'đang kết nối Facebook/YouTube...'}`, 'warn');
            }
          }, 5000);

          ffmpeg.stderr.on('data', (chunk) => {
            const line = chunk.toString().trim();
            if (!line) return;
            lastStderr = line.slice(0, 160);
            console.log('[FFmpeg]', line.slice(0, 200));
            if (!loggedFirstFrame && line.includes('frame=') && line.includes('fps=')) {
              loggedFirstFrame = true;
              clearTimeout(diagTimer);
              sendLog(`✅ Đang đẩy khung hình lên sóng: ${line.slice(0, 120)}`, 'success');
            } else if (/error|failed|rtmp|invalid|refused|timed out|denied/i.test(line)) {
              sendLog(line.slice(0, 180), 'warn');
            }
          });

          ffmpeg.on('close', (code) => {
            sendLog(`FFmpeg đã dừng (mã thoát: ${code}).`, 'info');
            ffmpeg = null;
          });
        } else if (msg.type === 'stop') {
          stopFfmpeg();
          sendLog('Đã dừng luồng phát trên máy chủ.', 'info');
        }
      } catch (err) {
        sendLog(`Lỗi cấu hình: ${err.message}`, 'error');
      }
      return;
    }

    // Dữ liệu video/audio nhị phân từ trình duyệt điện thoại (chống dồn hàng đợi gây trễ 1 phút)
    if (ffmpeg && ffmpeg.stdin.writable) {
      ffmpeg._chunksIn = (ffmpeg._chunksIn || 0) + 1;
      ffmpeg._bytesIn = (ffmpeg._bytesIn || 0) + (data.length || 0);
      // Không bao giờ bỏ qua 15 gói khởi tạo đầu tiên để giữ trọn header video/audio
      if (ffmpeg._chunksIn > 15 && ffmpeg.stdin.writableLength > 256 * 1024) {
        return;
      }
      ffmpeg.stdin.write(data);
    }
  });

  ws.on('close', () => {
    stopFfmpeg();
    leaveRoom();
  });

  ws.on('error', () => {
    stopFfmpeg();
    leaveRoom();
  });
});

server.listen(PORT, () => {
  console.log(`Pickleball Live Studio Relay đang chạy tại cổng ${PORT}`);
});
