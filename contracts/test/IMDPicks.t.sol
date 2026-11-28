// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {TestBase} from "./Vm.sol";
import {MockIMD, MockIntake} from "./Mocks.sol";
import {IMDPicks, IERC20, IIntake} from "../src/IMDPicks.sol";

contract IMDPicksTest is TestBase {
    address constant DEV = 0x83027AD9d0D5374335086c539dADD1db983441B0;
    address constant ALICE = address(0xA11CE);
    address constant BOB = address(0xB0B);
    MockIMD imd;
    MockIntake intake;
    IMDPicks picks;

    function setUp() public {
        imd = new MockIMD();
        intake = new MockIntake();
        picks = new IMDPicks(IERC20(address(imd)), IIntake(address(intake)), DEV);
        imd.mint(ALICE, 10e18);
        imd.mint(BOB, 10e18);
        imd.mint(address(this), 100e18);
        imd.approve(address(picks), 3e18);
        picks.fundReserve(3e18); // reserve covers three open purchases
    }

    function _slip(uint256 n, uint64 base) internal pure returns (IMDPicks.Game[] memory g) {
        g = new IMDPicks.Game[](n);
        for (uint256 i; i < n; i++) {
            // mixes sports: NBA, NHL, Premier League, UFC
            uint8[4] memory lg = [uint8(3), 1, 5, 0];
            g[i] = IMDPicks.Game(lg[i % 4], base + uint64(i), base + uint64(i), "Boston Celtics at New York Knicks");
        }
    }

    function _buy(address who, IMDPicks.Game[] memory g) internal returns (bytes32 id) {
        vm.startPrank(who);
        imd.approve(address(picks), 1e18);
        id = picks.buy(g);
        vm.stopPrank();
    }

    function test_split_is_exact_and_burn_is_verifiable() public {
        uint256 d0 = imd.balanceOf(DEV);
        _buy(ALICE, _slip(3, 401));
        address sink = picks.burnSink();
        assertEq(imd.balanceOf(ALICE), 9e18, "buyer pays exactly 1 IMD");
        assertEq(imd.balanceOf(DEV) - d0, 25e16, "developer gets 0.25 IMD");
        assertEq(imd.balanceOf(sink), 25e16, "0.25 IMD burned");
        assertEq(picks.totalBurned(), 25e16, "burn counter");
        assertEq(imd.balanceOf(intake.treasury()), 5e17, "swarm gets 0.5 IMD");
        assertEq(imd.balanceOf(address(picks)), 3e18, "contract keeps none of the payment");
        assertEq(imd.allowance(address(picks), address(intake)), 0, "no leftover allowance");
        assertTrue(intake.lastAction() == bytes32("job.open@job-1"), "action id");
        assertTrue(sink.code.length > 0 && sink.code.length < 40, "sink is a tiny contract with no functions");
        (bool ok,) = sink.call(abi.encodeWithSignature("transfer(address,uint256)", ALICE, 1));
        assertTrue(!ok, "sink rejects every call");
        assertEq(picks.liabilities(), 1e18, "liability recorded");
    }

    function test_fourteen_games_one_payment() public {
        bytes32 id = _buy(ALICE, _slip(14, 900));
        assertEq(imd.balanceOf(ALICE), 9e18, "14 games still cost exactly 1 IMD");
        assertEq(picks.gamesOf(id).length, 14, "all 14 games stored");
        assertEq(picks.purchase(id).gameCount, 14, "game count");
        assertTrue(intake.lastBody().length < 8000, "body stays compact");
    }

    function test_game_count_bounds() public {
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(IMDPicks.BadGameCount.selector);
        picks.buy(_slip(15, 1));
        vm.expectRevert(IMDPicks.BadGameCount.selector);
        picks.buy(new IMDPicks.Game[](0));
        vm.stopPrank();
    }

    function test_duplicate_game_in_slip_reverts() public {
        IMDPicks.Game[] memory g = _slip(3, 50);
        g[2] = g[0];
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.DuplicateGame.selector, 2));
        picks.buy(g);
        vm.stopPrank();
    }

    function test_same_slip_twice_reverts() public {
        bytes32 id = _buy(ALICE, _slip(2, 401));
        assertTrue(
            picks.purchase(id).slipKey == 0x1625e145e1f909922546b09d72a449123e9c667f532e3aefe07e8cbee5234318,
            "slip key equals the site's slipKeyOf"
        );
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.AlreadyPurchased.selector, id));
        picks.buy(_slip(2, 401));
        vm.stopPrank();
        _buy(BOB, _slip(2, 401)); // another wallet may buy the same slip
    }

    function test_reserve_must_cover_open_purchases() public {
        _buy(ALICE, _slip(1, 1));
        _buy(ALICE, _slip(1, 2));
        _buy(ALICE, _slip(1, 3));
        assertEq(picks.openSlots(), 0, "reserve fully committed");
        vm.startPrank(BOB);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.ReserveTooLow.selector, 4e18, 3e18));
        picks.buy(_slip(1, 4));
        vm.stopPrank();
    }

    function test_delivery_records_hash_uri_and_time() public {
        bytes32 id = _buy(ALICE, _slip(2, 7));
        vm.warp(5000);
        bool ok = intake.complete(address(picks), abi.encodeCall(IMDPicks.onResult, (id, bytes32(uint256(42)), "ipfs://cid/result.json")));
        assertTrue(ok, "callback fits the 200k gas budget");
        IMDPicks.Purchase memory p = picks.purchase(id);
        assertEq(uint256(p.status), 2, "delivered");
        assertEq(p.deliveredAt, 5000, "timestamped");
        assertTrue(p.resultHash == bytes32(uint256(42)), "hash");
        assertEq(picks.liabilities(), 0, "liability released");
        assertEq(picks.purchasesOf(ALICE).length, 1, "dashboard list");
        assertEq(picks.purchaseCount(), 1, "public list");
    }

    function test_callbacks_only_from_intake() public {
        bytes32 id = _buy(ALICE, _slip(1, 7));
        vm.expectRevert(IMDPicks.NotIntake.selector);
        picks.onResult(id, bytes32(0), "x");
        vm.expectRevert(IMDPicks.NotIntake.selector);
        picks.onFailure(id, 1, bytes32(0), 0, 0, "");
    }

    function test_failure_refunds_full_price() public {
        bytes32 id = _buy(ALICE, _slip(4, 7));
        intake.complete(address(picks), abi.encodeCall(IMDPicks.onFailure, (id, 1, bytes32("refused"), 0, 0, "")));
        vm.prank(BOB);
        vm.expectRevert(IMDPicks.NotBuyer.selector);
        picks.claimRefund(id);
        vm.prank(ALICE);
        picks.claimRefund(id);
        assertEq(imd.balanceOf(ALICE), 10e18, "full 1 IMD back");
        vm.prank(ALICE);
        vm.expectRevert(IMDPicks.NotRefundable.selector);
        picks.claimRefund(id);
        _buy(ALICE, _slip(4, 7)); // a refunded slip can be bought again
    }

    function test_timeout_refund_and_late_result_ignored() public {
        bytes32 id = _buy(ALICE, _slip(1, 7));
        vm.prank(ALICE);
        vm.expectRevert(IMDPicks.NotRefundable.selector);
        picks.claimRefund(id);
        vm.warp(block.timestamp + 14 days + 1);
        vm.prank(ALICE);
        picks.claimRefund(id);
        intake.complete(address(picks), abi.encodeCall(IMDPicks.onResult, (id, bytes32(uint256(1)), "late")));
        assertEq(uint256(picks.purchase(id).status), 4, "stays refunded");
        assertEq(picks.liabilities(), 0, "no double release");
    }

    function test_surplus_only() public {
        _buy(ALICE, _slip(1, 7));
        vm.prank(ALICE);
        vm.expectRevert(IMDPicks.NotDeveloper.selector);
        picks.withdrawSurplus(1);
        vm.prank(DEV);
        vm.expectRevert(abi.encodeWithSelector(IMDPicks.ReserveTooLow.selector, 4e18, 3e18));
        picks.withdrawSurplus(3e18);
        vm.prank(DEV);
        picks.withdrawSurplus(2e18);
        assertEq(picks.openSlots(), 0, "liability kept");
    }

    function test_self_exclusion() public {
        vm.prank(ALICE);
        picks.selfExclude(7 days);
        vm.prank(ALICE);
        picks.selfExclude(1 days); // cannot shorten
        assertEq(picks.excludedUntil(ALICE), block.timestamp + 7 days, "not shortened");
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert();
        picks.buy(_slip(1, 1));
        vm.stopPrank();
    }

    function test_label_and_league_validation() public {
        IMDPicks.Game[] memory g = _slip(2, 1);
        g[1].label = 'x","skill":"evil';
        vm.startPrank(ALICE);
        imd.approve(address(picks), 1e18);
        vm.expectRevert(IMDPicks.BadLabel.selector);
        picks.buy(g);
        g[1].label = "ok";
        g[1].league = 11;
        vm.expectRevert(IMDPicks.UnknownLeague.selector);
        picks.buy(g);
        vm.stopPrank();
    }
}
