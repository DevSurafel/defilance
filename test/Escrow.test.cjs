// Hardhat tests for DeFiLanceEscrow (and the PaymentGateway owner check).
// Run with: npm run test:contracts
const assert = require("node:assert/strict");
const { ethers, network } = require("hardhat");

const USDC = (n) => ethers.parseUnits(String(n), 6);
const DAY = 24 * 60 * 60;

// Mirrors the JobStatus enum in contracts/Escrow.sol
const Status = {
  IN_PROGRESS: 2n,
  SUBMITTED: 3n,
  REVISION_REQUESTED: 4n,
  COMPLETED: 5n,
  DISPUTED: 6n,
  REFUNDED: 7n,
};

async function increaseTime(seconds) {
  await network.provider.send("evm_increaseTime", [seconds]);
  await network.provider.send("evm_mine");
}

async function expectRevert(promise, reason) {
  await assert.rejects(promise, (err) => {
    assert.match(err.message, new RegExp(reason));
    return true;
  });
}

describe("DeFiLanceEscrow", function () {
  let owner, client, freelancer, platform, stranger;
  let token, escrow, escrowAddr;
  const JOB = 1n;
  const AMOUNT = USDC(1000);

  beforeEach(async function () {
    [owner, client, freelancer, platform, stranger] = await ethers.getSigners();

    token = await ethers.deployContract("MockUSDC");
    escrow = await ethers.deployContract("DeFiLanceEscrow", [platform.address]);
    escrowAddr = await escrow.getAddress();

    for (const s of [client, freelancer]) {
      await token.mint(s.address, USDC(10_000));
      await token.connect(s).approve(escrowAddr, ethers.MaxUint256);
    }
  });

  async function fund({ stake = false, revisions = 2 } = {}) {
    await escrow
      .connect(client)
      .fundJob(JOB, freelancer.address, await token.getAddress(), AMOUNT, stake, revisions);
  }

  async function submit() {
    await escrow.connect(freelancer).submitWork(JOB, "ipfs://work-v1", "abc123");
  }

  it("rejects a zero platform wallet in the constructor", async function () {
    await expectRevert(
      ethers.deployContract("DeFiLanceEscrow", [ethers.ZeroAddress]),
      "Invalid platform wallet"
    );
  });

  it("locks funds and the optional freelancer stake when a job is funded", async function () {
    await fund({ stake: true });
    const job = await escrow.getJob(JOB);
    assert.equal(job.status, Status.IN_PROGRESS);
    assert.equal(job.amount, AMOUNT);
    assert.equal(job.platformFee, USDC(20)); // 2% default
    assert.equal(job.freelancerStake, USDC(50)); // 5% default
    assert.equal(await token.balanceOf(escrowAddr), USDC(1050));
  });

  it("does not allow the same job id to be funded twice", async function () {
    await fund();
    await expectRevert(fund(), "Job already exists");
  });

  it("releases payment minus the platform fee when the client approves", async function () {
    await fund({ stake: true });
    await submit();
    const before = await token.balanceOf(freelancer.address);

    await escrow.connect(client).approveJob(JOB);

    // amount - fee + stake returned
    assert.equal((await token.balanceOf(freelancer.address)) - before, USDC(1030));
    assert.equal(await token.balanceOf(platform.address), USDC(20));
    assert.equal(await token.balanceOf(escrowAddr), 0n);
    assert.equal((await escrow.getJob(JOB)).status, Status.COMPLETED);
  });

  it("only lets the client approve and only the freelancer submit", async function () {
    await fund();
    await expectRevert(escrow.connect(stranger).submitWork(JOB, "x", "y"), "Not the freelancer");
    await submit();
    await expectRevert(escrow.connect(freelancer).approveJob(JOB), "Not the client");
  });

  it("tracks revisions and enforces the revision limit", async function () {
    await fund({ revisions: 1 });
    await submit();
    await escrow.connect(client).requestRevision(JOB, "Please fix the footer");
    assert.equal((await escrow.getJob(JOB)).status, Status.REVISION_REQUESTED);

    await escrow.connect(freelancer).submitRevision(JOB, "ipfs://work-v2", "def456");
    const revisions = await escrow.getRevisions(JOB);
    assert.equal(revisions.length, 2);
    assert.equal(revisions[1].notes, "Revision #1");

    await expectRevert(
      escrow.connect(client).requestRevision(JOB, "again"),
      "Max revisions exceeded"
    );
  });

  it("auto-releases payment only after the review window", async function () {
    await fund();
    await submit();
    await expectRevert(escrow.connect(stranger).autoReleasePayment(JOB), "Review period not over");

    await increaseTime(7 * DAY + 1);
    await escrow.connect(stranger).autoReleasePayment(JOB);
    assert.equal((await escrow.getJob(JOB)).status, Status.COMPLETED);
    assert.equal(await token.balanceOf(platform.address), USDC(20));
  });

  it("lets the client reclaim funds after the submission deadline", async function () {
    await fund({ stake: true });
    await expectRevert(escrow.connect(client).reclaimFunds(JOB), "Submission deadline not passed");

    await increaseTime(30 * DAY + 1);
    const clientBefore = await token.balanceOf(client.address);
    const freelancerBefore = await token.balanceOf(freelancer.address);
    await escrow.connect(client).reclaimFunds(JOB);

    assert.equal((await token.balanceOf(client.address)) - clientBefore, AMOUNT);
    assert.equal((await token.balanceOf(freelancer.address)) - freelancerBefore, USDC(50));
    assert.equal((await escrow.getJob(JOB)).status, Status.REFUNDED);
  });

  it("restricts releaseAfterTransferToAddress to arbitrators", async function () {
    await fund();
    await expectRevert(
      escrow.connect(stranger).releaseAfterTransferToAddress(JOB, stranger.address),
      "Not an arbitrator"
    );

    await escrow.connect(owner).setArbitrator(stranger.address, true);
    await escrow.connect(stranger).releaseAfterTransferToAddress(JOB, stranger.address);
    assert.equal(await token.balanceOf(stranger.address), USDC(980));
  });

  describe("disputes", function () {
    beforeEach(async function () {
      await fund({ stake: true });
      await submit();
      await escrow.connect(client).raiseDispute(JOB); // 2% deposit = 20 USDC
    });

    it("takes the arbitration deposit and marks the job disputed", async function () {
      const job = await escrow.getJob(JOB);
      assert.equal(job.status, Status.DISPUTED);
      assert.equal(job.arbitrationDeposit, USDC(20));
    });

    it("splits funds 50/50 and charges the fee only on the freelancer share", async function () {
      const clientBefore = await token.balanceOf(client.address);
      const freelancerBefore = await token.balanceOf(freelancer.address);

      await escrow.connect(owner).resolveDispute(JOB, 5000, false, false, "split");

      // client: 500 + 20 deposit back; freelancer: 500 + 50 stake - 10 fee
      assert.equal((await token.balanceOf(client.address)) - clientBefore, USDC(520));
      assert.equal((await token.balanceOf(freelancer.address)) - freelancerBefore, USDC(540));
      assert.equal(await token.balanceOf(platform.address), USDC(10));
      assert.equal(await token.balanceOf(escrowAddr), 0n);
    });

    it("does not underflow when the freelancer gets a tiny share (regression)", async function () {
      // 99.9% to the client, stake slashed: freelancer share (1 USDC) is smaller
      // than the full platform fee (20 USDC). The old code reverted here.
      await escrow.connect(owner).resolveDispute(JOB, 9990, false, true, "mostly refund");
      assert.equal((await escrow.getJob(JOB)).status, Status.COMPLETED);
      assert.equal(await token.balanceOf(escrowAddr), 0n);
    });

    it("gives everything back to the client on a full refund ruling", async function () {
      const clientBefore = await token.balanceOf(client.address);
      await escrow.connect(owner).resolveDispute(JOB, 10000, false, true, "refund");
      // 1000 + 20 deposit + 50 slashed stake
      assert.equal((await token.balanceOf(client.address)) - clientBefore, USDC(1070));
      assert.equal(await escrow.getReputationStrikes(freelancer.address), 1n);
      assert.equal(await token.balanceOf(escrowAddr), 0n);
    });

    it("can only be resolved by an arbitrator", async function () {
      await expectRevert(
        escrow.connect(stranger).resolveDispute(JOB, 0, false, false, "x"),
        "Not an arbitrator"
      );
    });
  });

  it("caps the platform fee at 10%", async function () {
    await expectRevert(escrow.connect(owner).setPlatformFee(1001), "Fee too high");
    await escrow.connect(owner).setPlatformFee(800);
    assert.equal(await escrow.defaultPlatformFee(), 800n);
  });
});

describe("PaymentGateway", function () {
  it("only lets the deployer recover stuck tokens", async function () {
    const [owner, , , , stranger] = await ethers.getSigners();
    const token = await ethers.deployContract("MockUSDC");
    const escrow = await ethers.deployContract("DeFiLanceEscrow", [owner.address]);
    const gateway = await ethers.deployContract("PaymentGateway", [
      await escrow.getAddress(),
      await token.getAddress(),
    ]);
    const gatewayAddr = await gateway.getAddress();
    await token.mint(gatewayAddr, USDC(5));

    // Hardhat cannot always decode this revert string (the gateway declares its
    // own IERC20 interface), so accept either the reason or a generic revert.
    await expectRevert(
      gateway.connect(stranger).recoverTokens(await token.getAddress(), USDC(5)),
      "Not owner|reverted"
    );
    assert.equal(await token.balanceOf(stranger.address), 0n);
    await gateway.connect(owner).recoverTokens(await token.getAddress(), USDC(5));
    assert.equal(await token.balanceOf(owner.address), USDC(5));
  });
});
