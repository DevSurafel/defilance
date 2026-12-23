import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.38.4';
import { ethers } from 'https://esm.sh/ethers@6.7.0';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const transferServiceUrl = Deno.env.get('TRANSFER_SERVICE_URL')!;
const transferServiceSecret = Deno.env.get('TRANSFER_SERVICE_SECRET')!;
const rpcUrl = Deno.env.get('RPC_URL')!;
const walletPrivateKey = Deno.env.get('WALLET_PRIVATE_KEY')!;
const contractAddress = Deno.env.get('CONTRACT_ADDRESS')!;
const appUrl = (Deno.env.get('APP_URL') || 'https://de-fi-lance-beta.vercel.app').replace(/\/$/, '');

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const ESCROW_ABI = [
  'function approveJob(uint256 jobId) external',
  'function releaseAfterTransfer(uint256 jobId) external',
  'function releaseAfterTransferToAddress(uint256 jobId, address sellerAddress) external',
  'function getJob(uint256 jobId) external view returns (tuple(address client, address freelancer, address token, uint256 amount, uint256 platformFee, uint256 freelancerStake, uint256 arbitrationDeposit, uint256 submissionDeadline, uint256 reviewDeadline, uint256 approvalDeadline, string ipfsHash, string gitCommitHash, uint256 currentRevisionNumber, uint256 allowedRevisions, bool autoReleaseEnabled, uint8 status, bool exists))'
];

// Convert UUID to numeric ID for blockchain
const uuidToNumericId = (uuid: string): bigint => {
  const hex = uuid.replace(/-/g, '').slice(0, 16);
  return BigInt('0x' + hex);
};

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    console.log('📨 Request received:', JSON.stringify(body));
    
    const { jobId, channelUsername, action } = body;
    
    if (!jobId) {
      return jsonResponse({ error: 'jobId is required' }, 400);
    }

    if (!transferServiceUrl || !transferServiceSecret) {
      throw new Error('Transfer service not configured. Set TRANSFER_SERVICE_URL and TRANSFER_SERVICE_SECRET.');
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Authenticate the caller: only the seller of this job may trigger
    // an ownership check or transfer.
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user) {
      return jsonResponse({ error: 'Unauthorized' }, 401);
    }

    // Get job details
    const { data: job, error: jobError } = await supabase
      .from('jobs')
      .select('*')
      .eq('id', jobId)
      .single();

    if (jobError || !job) {
      return jsonResponse({ error: 'Job not found' }, 404);
    }

    if (job.freelancer_id !== authData.user.id) {
      return jsonResponse({ error: 'Only the seller of this job can do this' }, 403);
    }

    // Lightweight mode used by the frontend before the seller confirms the
    // transfer. It proxies the check so the service secret never reaches the browser.
    if (action === 'check-ownership') {
      const { data: listingForCheck } = await supabase
        .from('social_media_listings')
        .select('account_name')
        .eq('id', job.listing_id)
        .single();

      if (!listingForCheck?.account_name) {
        return jsonResponse({ error: 'Listing has no channel username' }, 400);
      }

      const checkResponse = await fetch(`${transferServiceUrl}/api/check-ownership`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Secret': transferServiceSecret,
        },
        body: JSON.stringify({ channelUsername: listingForCheck.account_name }),
      });
      const checkResult = await checkResponse.json().catch(() => ({}));
      if (!checkResponse.ok) {
        return jsonResponse({ error: checkResult.error || `Transfer service returned ${checkResponse.status}` }, 502);
      }
      return jsonResponse(checkResult);
    }

    // The frontend may pass the wallet explicitly; otherwise use the one the
    // seller saved on the job when confirming the transfer.
    const sellerWalletAddress: string | undefined =
      body.sellerWalletAddress || job.freelancer_wallet_address;

    if (!sellerWalletAddress || !/^0x[a-fA-F0-9]{40}$/.test(sellerWalletAddress)) {
      return jsonResponse({ error: 'Valid seller wallet address is required' }, 400);
    }

    console.log('🔍 Processing Telegram auto-transfer for job:', jobId);

    if (job.status !== 'awaiting_escrow_verification') {
      return jsonResponse({ error: `Job status is ${job.status}, expected awaiting_escrow_verification` }, 409);
    }

    // Get listing details
    const { data: listing, error: listingError } = await supabase
      .from('social_media_listings')
      .select('account_name, platform')
      .eq('id', job.listing_id)
      .single();

    if (listingError || !listing) {
      throw new Error(`Failed to fetch listing: ${listingError?.message}`);
    }

    if (listing.platform !== 'telegram') {
      throw new Error('Job is not for a Telegram channel/group');
    }

    let targetChannelUsername = channelUsername || listing.account_name;
    
    if (!targetChannelUsername || targetChannelUsername.trim() === '') {
      throw new Error('Channel username not provided');
    }
    
    console.log('📢 Target channel:', targetChannelUsername);

    // Get buyer profile
    const { data: buyerProfile, error: profileError } = await supabase
      .from('profiles')
      .select('telegram_username')
      .eq('id', job.client_id)
      .single();

    if (profileError || !buyerProfile?.telegram_username) {
      throw new Error('Buyer telegram username not found');
    }

    const buyerUsername = buyerProfile.telegram_username;
    console.log('👤 Buyer username:', buyerUsername);

    // Call the external transfer service
    console.log('📡 Calling transfer service...');
    const transferResponse = await fetch(`${transferServiceUrl}/api/transfer-ownership`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Secret': transferServiceSecret,
      },
      body: JSON.stringify({
        jobId,
        channelUsername: targetChannelUsername,
        buyerUsername,
      }),
    });

    const transferResult = await transferResponse.json();
    console.log('📥 Transfer service response:', transferResult);

    if (!transferResponse.ok) {
      if (transferResponse.status === 400) {
        return new Response(
          JSON.stringify(transferResult),
          {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
      
      throw new Error(transferResult.error || 'Transfer service failed');
    }

    // Transfer complete - check if job is funded on-chain
    console.log('🔍 Checking if job is funded on blockchain...');
    let paymentReleased = false;
    
    try {
      // Connect to blockchain
      const provider = new ethers.JsonRpcProvider(rpcUrl);
      const wallet = new ethers.Wallet(walletPrivateKey, provider);
      const contract = new ethers.Contract(contractAddress, ESCROW_ABI, wallet);
      
      console.log(`🔑 Using wallet address: ${wallet.address}`);
      
      // Convert UUID to numeric job ID
      const numericJobId = uuidToNumericId(jobId);
      console.log(`🔢 Job ID ${jobId} -> ${numericJobId}`);
      console.log(`💰 Seller wallet address: ${sellerWalletAddress}`);
      
      // First check if job exists on-chain
      console.log('📝 Checking if job exists on smart contract...');
      const jobData = await contract.getJob(numericJobId);
      
      if (!jobData.exists) {
        console.log('⚠️ Job not funded on blockchain yet');
        
        // Update to under_review so buyer knows to fund first
        await supabase
          .from('jobs')
          .update({
            status: 'under_review',
            review_deadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          })
          .eq('id', jobId);
        
        console.log('✅ Job status updated to under_review - awaiting funding');
        
        // Notify buyer to fund the escrow
        try {
          await supabase.functions.invoke('send-telegram-notification', {
            body: {
              recipient_id: job.client_id,
              message: `⚠️ Action Required!\n\n${listing.account_name} has been transferred to you, but the escrow payment has not been funded yet.\n\n🔒 Please fund the escrow to complete the purchase and release payment to the seller.`,
              url: `${appUrl}/jobs/${jobId}`,
              button_text: 'Fund Escrow'
            }
          });
          console.log('✅ Funding reminder sent to buyer');
        } catch (notifError) {
          console.error('⚠️ Failed to send funding reminder:', notifError);
        }
        
      } else {
        console.log('✅ Job exists on-chain, proceeding with payment release');
        
        // Call releaseAfterTransferToAddress with seller's wallet address and proper gas settings
        console.log('📝 Calling releaseAfterTransferToAddress on smart contract...');
        console.log(`💰 Releasing payment to: ${sellerWalletAddress}`);
        
        // Use fixed higher gas prices for Polygon Amoy (network suggestions are often too low)
        const gasOptions = {
          maxFeePerGas: ethers.parseUnits('100', 'gwei'),
          maxPriorityFeePerGas: ethers.parseUnits('50', 'gwei'),
          gasLimit: 500000n
        };
        
        console.log('⛽ Using gas settings:', {
          maxFeePerGas: gasOptions.maxFeePerGas.toString(),
          maxPriorityFeePerGas: gasOptions.maxPriorityFeePerGas.toString(),
          gasLimit: gasOptions.gasLimit.toString()
        });
        
        const tx = await contract.releaseAfterTransferToAddress(numericJobId, sellerWalletAddress, gasOptions);
        console.log('⏳ Transaction sent:', tx.hash);
        
        // Wait for confirmation
        const receipt = await tx.wait();
        console.log('✅ Transaction confirmed:', receipt.hash);
        console.log(`🔗 View on Polygonscan: https://amoy.polygonscan.com/tx/${receipt.hash}`);
        
        // Update job status to completed
        const { error: statusError } = await supabase
          .from('jobs')
          .update({
            status: 'completed',
            completed_at: new Date().toISOString(),
          })
          .eq('id', jobId);

        paymentReleased = true;

        if (statusError) {
          console.error('❌ Failed to update job status:', statusError);
        } else {
          console.log('✅ Job status updated to completed');
        }
      }
      
    } catch (contractError: any) {
      console.error('❌ Blockchain error:', contractError);
      
      // Check if it's a "Job does not exist" error
      if (contractError?.message?.includes('Job does not exist') || contractError?.reason?.includes('Job does not exist')) {
        console.log('⚠️ Job not funded - setting to under_review');
        
        await supabase
          .from('jobs')
          .update({
            status: 'under_review',
            review_deadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          })
          .eq('id', jobId);
        
        // Notify buyer to fund
        try {
          await supabase.functions.invoke('send-telegram-notification', {
            body: {
              recipient_id: job.client_id,
              message: `⚠️ Action Required!\n\n${listing.account_name} has been transferred to you, but escrow is not funded.\n\n🔒 Please fund the escrow to complete payment.`,
              url: `${appUrl}/jobs/${jobId}`,
              button_text: 'Fund Escrow'
            }
          });
        } catch (notifError) {
          console.error('⚠️ Failed to send notification:', notifError);
        }
      } else {
        // Other blockchain error - set to under_review for manual handling
        await supabase
          .from('jobs')
          .update({
            status: 'under_review',
            review_deadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          })
          .eq('id', jobId);
        
        console.log('⚠️ Blockchain error - job set to under_review for manual approval');
      }
    }

    // Update listing status to sold
    if (job.listing_id) {
      const { error: listingError } = await supabase
        .from('social_media_listings')
        .update({ status: 'sold' })
        .eq('id', job.listing_id);

      if (listingError) {
        console.error('❌ Failed to update listing status:', listingError);
      } else {
        console.log('✅ Listing marked as sold');
      }
    }

    // Notify buyer that transfer is complete
    // (only when payment was actually released; otherwise the buyer already got
    // a "fund the escrow" reminder above)
    if (paymentReleased) try {
      await supabase.functions.invoke('send-telegram-notification', {
        body: {
          recipient_id: job.client_id,
          message: `🎉 Transfer Complete!\n\n${listing.account_name} has been successfully transferred to you and payment has been released to the seller.\n\n✅ Transaction completed!`,
          url: `${appUrl}/jobs/${jobId}`,
          button_text: 'View Purchase'
        }
      });
      console.log('✅ Buyer notification sent');
    } catch (notifError) {
      console.error('⚠️ Failed to send buyer notification:', notifError);
    }

    // Notify seller that payment is released
    const walletShort = `${sellerWalletAddress.slice(0, 6)}...${sellerWalletAddress.slice(-4)}`;
    if (paymentReleased) try {
      await supabase.functions.invoke('send-telegram-notification', {
        body: {
          recipient_id: job.freelancer_id,
          message: `💰 Payment Released!\n\nOwnership of ${listing.account_name} has been transferred to the buyer and payment has been automatically released to your wallet (${walletShort}).\n\n✅ Sale completed!`,
          url: `${appUrl}/jobs/${jobId}`,
          button_text: 'View Sale'
        }
      });
      console.log('✅ Seller notification sent');
    } catch (notifError) {
      console.error('⚠️ Failed to send seller notification:', notifError);
    }

    return new Response(
      JSON.stringify({
        success: true,
        paymentReleased,
        message: paymentReleased
          ? 'Ownership transferred and payment released successfully!'
          : 'Ownership transferred. Payment is pending escrow funding or manual review.',
        jobId: jobId,
        status: paymentReleased ? 'completed' : 'under_review'
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error: any) {
    console.error('❌ Error in telegram-auto-transfer:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
