// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IERC20 {
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
    function approve(address spender, uint256 amount) external returns (bool);
    function balanceOf(address who) external view returns (uint256);
}

/// The IMD Intake (v2): takes a payment and an ask in one transaction and calls back with the result.
interface IIntake {
    struct Callback {
        address target;
        bytes4 selector;
    }

    function requestWithFailure(
        bytes32 action,
        bytes calldata body,
        Callback calldata callback,
        bytes4 onFailure,
        address asset,
        uint256 amount
    ) external returns (bytes32 requestId);
}

/// @title IMD Burn Sink
/// @notice The burn destination for IMD PICKS. It has no functions at all: its runtime code reverts on
/// every call, so it can never call `transfer` or `approve`, and as a contract it has no private key
/// that could sign a permit. IMD sent here can never move again. Anyone can verify this by reading
/// its bytecode (a few bytes that only revert) and `IMDPicks.totalBurned()` against
/// `IMD.balanceOf(burnSink)`.
contract IMDBurnSink {}

/// @title IMD PICKS
/// @notice One purchase = exactly 1 IMD for one Swarm parlay analysis of 1 to 14 upcoming games.
/// The buyer chooses games only. The Swarm chooses each pick, or No bet.
///   0.50 IMD pays the IMD Swarm (job.open on the IMD Intake) for the research job.
///   0.25 IMD goes to the developer wallet.
///   0.25 IMD is burned: sent to an IMDBurnSink this contract deployed, which can never move it.
/// The result's keccak-256 and URI come back onchain. A failed or missing analysis is refunded in full
/// (1 IMD) from a refund reserve that must cover every open purchase before a new one is accepted.
/// @dev No owner, no upgrade, no pause, no fee switch. Everything that matters is immutable.
contract IMDPicks {
    // ------------------------------------------------------------------ constants
    bytes32 public constant ACTION = "job.open@job-1";
    uint256 public constant PRICE = 1e18;
    uint256 public constant SWARM_SHARE = 5e17;
    uint256 public constant DEVELOPER_SHARE = 25e16;
    uint256 public constant BURN_SHARE = 25e16;
    uint256 public constant MAX_GAMES = 14;
    /// A purchase with no result after this long can be refunded by its buyer.
    uint256 public constant RESULT_TIMEOUT = 14 days;
    uint256 public constant MAX_SELF_EXCLUSION = 3650 days;
    uint8 public constant LEAGUE_COUNT = 11;
    uint256 public constant MAX_LABEL = 120;

    // ------------------------------------------------------------------ immutables
    IERC20 public immutable imd;
    IIntake public immutable intake;
    address public immutable developer;
    address public immutable burnSink;

    // ------------------------------------------------------------------ state
    enum Status {
        None,
        Pending,
        Delivered,
        Failed,
        Refunded
    }

    struct Game {
        uint8 league;
        uint64 eventId;
        uint64 competitionId;
        string label;
    }

    struct GameRef {
        uint8 league;
        uint64 eventId;
        uint64 competitionId;
    }

    struct Purchase {
        address buyer;
        uint64 paidAt;
        uint64 deliveredAt;
        Status status;
        uint8 gameCount;
        bytes32 slipKey;
        bytes32 resultHash;
        string uri;
    }

    mapping(bytes32 requestId => Purchase) internal _purchases;
    mapping(bytes32 requestId => GameRef[]) internal _games;
    /// buyer => slipKey => the request that bought it (zero when never bought)
    mapping(address buyer => mapping(bytes32 slipKey => bytes32 requestId)) public requestOf;
    mapping(address buyer => bytes32[]) internal _byBuyer;
    bytes32[] internal _all;
    /// Buyer-chosen lockout: no purchases until this time. It cannot be shortened.
    mapping(address buyer => uint64) public excludedUntil;
    /// IMD held back for refunds of purchases that are pending or failed and unclaimed.
    uint256 public liabilities;
    /// Every IMD this contract has sent to the burn sink.
    uint256 public totalBurned;
    uint256 private _lock = 1;

    // ------------------------------------------------------------------ events
    event Purchased(address indexed buyer, bytes32 indexed requestId, bytes32 indexed slipKey, uint8 gameCount);
    event GameSelected(
        bytes32 indexed requestId, uint8 index, uint8 league, uint64 eventId, uint64 competitionId, string label
    );
    event Burned(bytes32 indexed requestId, uint256 amount, uint256 totalBurned);
    event Delivered(bytes32 indexed requestId, bytes32 resultHash, string uri);
    event AnalysisFailed(bytes32 indexed requestId, uint8 status, bytes32 reason);
    event Refunded(bytes32 indexed requestId, address indexed buyer, uint256 amount);
    event ReserveFunded(address indexed from, uint256 amount);
    event SurplusWithdrawn(uint256 amount);
    event SelfExcluded(address indexed buyer, uint64 until);

    // ------------------------------------------------------------------ errors
    error UnknownLeague();
    error BadLabel();
    error BadGameCount();
    error DuplicateGame(uint256 index);
    error AlreadyPurchased(bytes32 requestId);
    error SelfExclusionActive(uint64 until);
    error ReserveTooLow(uint256 needed, uint256 held);
    error NotIntake();
    error NotBuyer();
    error NotRefundable();
    error NotDeveloper();
    error TooLong();
    error TransferFailed();
    error Reentrant();
    error DuplicateRequest();
    error ZeroAddress();

    modifier nonReentrant() {
        if (_lock != 1) revert Reentrant();
        _lock = 2;
        _;
        _lock = 1;
    }

    constructor(IERC20 imd_, IIntake intake_, address developer_) {
        if (address(imd_) == address(0) || address(intake_) == address(0) || developer_ == address(0)) {
            revert ZeroAddress();
        }
        imd = imd_;
        intake = intake_;
        developer = developer_;
        burnSink = address(new IMDBurnSink());
    }

    // ------------------------------------------------------------------ buying
    /// @notice Pay 1 IMD for one Swarm analysis of 1 to 14 ESPN games. Approve this contract for 1 IMD first.
    /// @param games the selected games, each a league index (see leagueOf), ESPN ids and a plain ASCII label
    function buy(Game[] calldata games) external nonReentrant returns (bytes32 requestId) {
        uint256 n = games.length;
        if (n == 0 || n > MAX_GAMES) revert BadGameCount();
        uint64 until = excludedUntil[msg.sender];
        if (until > block.timestamp) revert SelfExclusionActive(until);

        bytes32[] memory keys = new bytes32[](n);
        for (uint256 i; i < n; i++) {
            Game calldata g = games[i];
            if (g.league >= LEAGUE_COUNT) revert UnknownLeague();
            _checkLabel(g.label);
            keys[i] = eventKeyOf(g.league, g.eventId, g.competitionId);
            for (uint256 j; j < i; j++) {
                if (keys[j] == keys[i]) revert DuplicateGame(i);
            }
        }
        bytes32 slip = keccak256(abi.encodePacked(keys));
        bytes32 prior = requestOf[msg.sender][slip];
        if (prior != bytes32(0) && _purchases[prior].status != Status.Refunded) revert AlreadyPurchased(prior);

        // Every open purchase must stay refundable: the reserve held here covers them all.
        uint256 held = imd.balanceOf(address(this));
        if (held < liabilities + PRICE) revert ReserveTooLow(liabilities + PRICE, held);

        _pull(msg.sender, PRICE);
        _send(developer, DEVELOPER_SHARE);
        _send(burnSink, BURN_SHARE);
        totalBurned += BURN_SHARE;
        if (!imd.approve(address(intake), SWARM_SHARE)) revert TransferFailed();
        requestId = intake.requestWithFailure(
            ACTION,
            bodyOf(games),
            IIntake.Callback({target: address(this), selector: this.onResult.selector}),
            this.onFailure.selector,
            address(imd),
            SWARM_SHARE
        );
        if (requestId == bytes32(0) || _purchases[requestId].status != Status.None) revert DuplicateRequest();

        Purchase storage p = _purchases[requestId];
        p.buyer = msg.sender;
        p.paidAt = uint64(block.timestamp);
        p.status = Status.Pending;
        p.gameCount = uint8(n);
        p.slipKey = slip;
        _storeGames(requestId, games);
        requestOf[msg.sender][slip] = requestId;
        _byBuyer[msg.sender].push(requestId);
        _all.push(requestId);
        liabilities += PRICE;

        emit Purchased(msg.sender, requestId, slip, uint8(n));
        _emitGames(requestId, games);
        emit Burned(requestId, BURN_SHARE, totalBurned);
    }

    // ------------------------------------------------------------------ intake callbacks
    /// @notice The Intake hands over a finished job: keccak-256 of result.json and where it lives.
    function onResult(bytes32 requestId, bytes32 resultHash, string calldata uri) external {
        if (msg.sender != address(intake)) revert NotIntake();
        Purchase storage p = _purchases[requestId];
        if (p.status != Status.Pending) return; // unknown, refunded or settled: nothing to do
        p.status = Status.Delivered;
        p.deliveredAt = uint64(block.timestamp);
        p.resultHash = resultHash;
        p.uri = uri;
        liabilities -= PRICE;
        emit Delivered(requestId, resultHash, uri);
    }

    /// @notice The Intake reports a refusal (status 1) or no result (status 2). Moves no value:
    /// the buyer claims the refund in a later call.
    function onFailure(bytes32 requestId, uint8 status, bytes32 reason, uint16, uint16, bytes calldata) external {
        if (msg.sender != address(intake)) revert NotIntake();
        Purchase storage p = _purchases[requestId];
        if (p.status != Status.Pending) return;
        p.status = Status.Failed;
        emit AnalysisFailed(requestId, status, reason);
    }

    // ------------------------------------------------------------------ refunds and reserve
    /// @notice Refund the full 1 IMD for a failed analysis, or one with no result after RESULT_TIMEOUT.
    function claimRefund(bytes32 requestId) external nonReentrant {
        Purchase storage p = _purchases[requestId];
        if (p.buyer != msg.sender) revert NotBuyer();
        bool late = p.status == Status.Pending && block.timestamp > uint256(p.paidAt) + RESULT_TIMEOUT;
        if (p.status != Status.Failed && !late) revert NotRefundable();
        p.status = Status.Refunded;
        liabilities -= PRICE;
        _send(msg.sender, PRICE);
        emit Refunded(requestId, msg.sender, PRICE);
    }

    /// @notice Anyone may add IMD to the refund reserve. It can only leave as a refund or as surplus to the developer.
    function fundReserve(uint256 amount) external nonReentrant {
        _pull(msg.sender, amount);
        emit ReserveFunded(msg.sender, amount);
    }

    /// @notice The developer may take back reserve that no open purchase could need.
    function withdrawSurplus(uint256 amount) external nonReentrant {
        if (msg.sender != developer) revert NotDeveloper();
        uint256 held = imd.balanceOf(address(this));
        if (held < liabilities + amount) revert ReserveTooLow(liabilities + amount, held);
        _send(developer, amount);
        emit SurplusWithdrawn(amount);
    }

    // ------------------------------------------------------------------ responsible play
    /// @notice Lock your own wallet out of purchases for `duration` seconds. It can be extended, never shortened.
    function selfExclude(uint64 duration) external {
        if (duration > MAX_SELF_EXCLUSION) revert TooLong();
        uint64 until = uint64(block.timestamp) + duration;
        if (until > excludedUntil[msg.sender]) excludedUntil[msg.sender] = until;
        emit SelfExcluded(msg.sender, excludedUntil[msg.sender]);
    }

    // ------------------------------------------------------------------ views
    function purchase(bytes32 requestId) external view returns (Purchase memory) {
        return _purchases[requestId];
    }

    function gamesOf(bytes32 requestId) external view returns (GameRef[] memory) {
        return _games[requestId];
    }

    function purchasesOf(address buyer) external view returns (bytes32[] memory) {
        return _byBuyer[buyer];
    }

    function purchaseCount() external view returns (uint256) {
        return _all.length;
    }

    function purchaseIds(uint256 offset, uint256 limit) external view returns (bytes32[] memory ids) {
        uint256 n = _all.length;
        if (offset >= n) return new bytes32[](0);
        uint256 end = offset + limit > n ? n : offset + limit;
        ids = new bytes32[](end - offset);
        for (uint256 i = offset; i < end; i++) ids[i - offset] = _all[i];
    }

    /// @notice How many more purchases the reserve can cover right now.
    function openSlots() external view returns (uint256) {
        uint256 held = imd.balanceOf(address(this));
        return held > liabilities ? (held - liabilities) / PRICE : 0;
    }

    function eventKeyOf(uint8 league, uint64 eventId, uint64 competitionId) public pure returns (bytes32) {
        return keccak256(abi.encode(league, eventId, competitionId));
    }

    /// @notice ESPN API path and display name for each supported league.
    function leagueOf(uint8 league) public pure returns (string memory path, string memory name) {
        if (league == 0) return ("mma/ufc", "UFC");
        if (league == 1) return ("hockey/nhl", "NHL");
        if (league == 2) return ("football/nfl", "NFL");
        if (league == 3) return ("basketball/nba", "NBA");
        if (league == 4) return ("baseball/mlb", "MLB");
        if (league == 5) return ("soccer/eng.1", "Premier League");
        if (league == 6) return ("soccer/esp.1", "LaLiga");
        if (league == 7) return ("soccer/uefa.champions", "UEFA Champions League");
        if (league == 8) return ("soccer/usa.1", "MLS");
        if (league == 9) return ("tennis/atp", "ATP tennis");
        if (league == 10) return ("tennis/wta", "WTA tennis");
        revert UnknownLeague();
    }

    /// @notice The exact job body sent to the IMD Intake: compact JSON, fixed skill and outputs.
    /// Labels are checked by _checkLabel before this runs inside buy.
    function bodyOf(Game[] calldata games) public pure returns (bytes memory) {
        bytes memory list;
        for (uint256 i; i < games.length; i++) {
            Game calldata g = games[i];
            (string memory path, string memory name) = leagueOf(g.league);
            list = abi.encodePacked(
                list,
                " (",
                _u(i + 1),
                ") ",
                name,
                ": ",
                g.label,
                ", ESPN path ",
                path,
                ", event ",
                _u(g.eventId),
                ", competition ",
                _u(g.competitionId),
                "."
            );
        }
        return abi.encodePacked(
            '{"objective":"IMD PICKS paid parlay analysis. The buyer selected ',
            _u(games.length),
            " upcoming games and chose no picks; you choose each pick or No bet.",
            list,
            " ESPN public data per game: https://site.api.espn.com/apis/site/v2/sports/{path}/summary?event={event}. ",
            "Use sport-specific analysts, independent online research, statistical models and a critical reviewer that challenges every pick. ",
            "Research statistics, expert predictions, injuries and health, confirmed lineups, weather, fatigue and travel, tactics and styles, experience under pressure, motivation, odds movements, recent news and head-to-head history. ",
            "Never rely only on statistics or unbeaten records: check opponent quality, stylistic edges, weaknesses and upset risk. Never invent data; cite only sources you read. If evidence is thin or a game has started, set selection to No bet. ",
            "Write artifacts/pick.json as one JSON object: picks (array, one per game in the order above, each with eventId, competitionId, league, matchup, market moneyline, selection exactly one competitor name as ESPN lists it or Draw or No bet, americanOdds number, probability 0-1 for the selection, confidence 0-1, risk low medium or high, reasoning two to four sentences, counterpoint the strongest case against, sources array of URLs), ",
            "parlay (object with legs count of picks that are not No bet, combinedProbability, combinedAmericanOdds, risk, summary) and generatedAt ISO time. ",
            "Write artifacts/analysis.md with the full reasoning per game, the reviewer's challenges, a risk analysis and all sources. Never promise winnings: every outcome is uncertain.",
            '","skill":"research-report","outputs":[{"name":"pick","path":"artifacts/pick.json","mediaType":"application/json"},{"name":"analysis","path":"artifacts/analysis.md","mediaType":"text/markdown"}]}'
        );
    }

    // ------------------------------------------------------------------ internals
    function _storeGames(bytes32 requestId, Game[] calldata games) internal {
        GameRef[] storage refs = _games[requestId];
        for (uint256 i; i < games.length; i++) {
            refs.push(GameRef(games[i].league, games[i].eventId, games[i].competitionId));
        }
    }

    function _emitGames(bytes32 requestId, Game[] calldata games) internal {
        for (uint256 i; i < games.length; i++) {
            Game calldata g = games[i];
            emit GameSelected(requestId, uint8(i), g.league, g.eventId, g.competitionId, g.label);
        }
    }

    /// Letters, digits, space and . , ' & - ( ) / : only, so the body is always valid JSON.
    function _checkLabel(string calldata label) internal pure {
        bytes calldata b = bytes(label);
        if (b.length == 0 || b.length > MAX_LABEL) revert BadLabel();
        for (uint256 i; i < b.length; i++) {
            bytes1 c = b[i];
            bool ok = (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c == " "
                || c == "." || c == "," || c == "'" || c == "&" || c == "-" || c == "(" || c == ")" || c == "/"
                || c == ":";
            if (!ok) revert BadLabel();
        }
    }

    function _u(uint256 v) internal pure returns (string memory) {
        if (v == 0) return "0";
        uint256 len;
        for (uint256 t = v; t != 0; t /= 10) len++;
        bytes memory out = new bytes(len);
        while (v != 0) {
            out[--len] = bytes1(uint8(48 + (v % 10)));
            v /= 10;
        }
        return string(out);
    }

    function _pull(address from, uint256 amount) internal {
        (bool ok, bytes memory ret) =
            address(imd).call(abi.encodeCall(IERC20.transferFrom, (from, address(this), amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }

    function _send(address to, uint256 amount) internal {
        (bool ok, bytes memory ret) = address(imd).call(abi.encodeCall(IERC20.transfer, (to, amount)));
        if (!ok || (ret.length != 0 && !abi.decode(ret, (bool)))) revert TransferFailed();
    }
}
