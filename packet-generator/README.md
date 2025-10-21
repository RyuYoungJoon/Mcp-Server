# Packet Generator & Game Server MCP

패킷 생성과 게임 서버 관리를 통합한 MCP 서버입니다.

## 기능

### 📦 Packet Generator (패킷 생성)

1. **analyze_proto** - Protocol.proto 파일 분석
2. **add_packet** - 새로운 패킷 추가
3. **compile_and_deploy** - protoc 컴파일 및 파일 배포
4. **add_packet_and_generate** - 패킷 추가부터 배포까지 자동화

### 🎮 Game Server Management (게임 서버 관리)

5. **get_player_info** - 플레이어 상세 정보 조회
6. **get_player_inventory** - 플레이어 인벤토리 조회
7. **check_player_online** - 플레이어 접속 상태 확인
8. **get_top_players** - 레벨 순위 상위 플레이어 목록
9. **get_server_status** - 서버 상태 모니터링
10. **get_matchmaking_status** - 매치메이킹 대기열 상태
11. **get_new_player_stats** - 신규 유저 가입 추이 분석
12. **get_dungeon_clear_rates** - 던전 클리어율 통계
13. **get_server_load** - 서버 부하 모니터링

## 설치

```bash
npm install
npm run build
```

## 사용 방법

### Claude Desktop에서 설정

`claude_desktop_config.json` 파일에 다음을 추가:

```json
{
  "mcpServers": {
    "packet-generator-game-server": {
      "command": "node",
      "args": ["C:\\Work\\McpServer\\packet-generator\\index.js"]
    }
  }
}
```

### 예시 사용

#### 패킷 생성 예시

```
"Combat 패킷을 추가해줘. 필드는 targetId(int32), damage(int32), skillId(int32)로 구성해줘"
```

#### 게임 서버 관리 예시

```
"player_001의 정보를 보여줘"
"현재 서버 상태를 확인해줘"
"최근 7일간 신규 가입자 통계를 보여줘"
"던전 클리어율을 분석해줘"
```

## 주요 기능 설명

### Packet Generator

- **Protocol.proto 분석**: 정의된 패킷 목록과 통계 확인
- **패킷 자동 생성**: Req/Ack 쌍으로 패킷 자동 생성
- **빌드 파이프라인**: protoc 컴파일, 핸들러 생성, 파일 배포 자동화
- **GenPackets.bat 대체**: 기존 배치 파일 기능을 MCP로 통합

### Game Server Management

- **플레이어 관리**: 플레이어 정보, 인벤토리, 접속 상태 조회
- **서버 모니터링**: 실시간 서버 상태, 부하, 동접자 수 확인
- **게임 통계**: 신규 가입자, 던전 클리어율, 매치메이킹 대기열 분석
- **Mock 데이터**: 실제 DB 없이 테스트 가능한 샘플 데이터 제공

## 개발

```bash
# TypeScript 컴파일
npm run build

# Watch 모드로 개발
npm run watch

# 직접 실행
npm start
```

## 통합 이점

1. **단일 MCP 서버**: 패킷 생성과 서버 관리를 하나의 MCP로 통합
2. **워크플로우 간소화**: Claude에서 패킷 생성부터 서버 관리까지 원스톱
3. **컨텍스트 공유**: 게임 개발 관련 작업을 하나의 대화에서 처리
4. **확장 용이**: 추가 기능을 쉽게 통합 가능

## 버전

- **v2.0.0** - Packet Generator와 Game Server 기능 통합
- **v1.0.0** - 초기 Packet Generator 버전

## License

MIT
